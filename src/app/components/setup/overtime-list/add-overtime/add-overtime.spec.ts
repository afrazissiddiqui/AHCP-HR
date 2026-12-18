import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import {
  AttendanceDailyRecord,
  AttendanceManagementService,
} from '../../../../services/attendance-management.service';
import { AlertService } from '../../../../services/alert.service';
import {
  ApplicationFormDetail,
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../services/application-form.service';
import { EmployeeShiftAllocationService } from '../../../../services/employee-shift-allocation.service';
import { OvertimeListService } from '../../../../services/overtime-list.service';
import { WorkstationService } from '../../../../services/workstation.service';
import { AddOvertimeComponent } from './add-overtime';

describe('AddOvertimeComponent', () => {
  let fixture: ComponentFixture<AddOvertimeComponent>;
  let applicationFormService: jasmine.SpyObj<ApplicationFormService>;
  let employeeShiftAllocationService: jasmine.SpyObj<EmployeeShiftAllocationService>;
  let overtimeListService: jasmine.SpyObj<OvertimeListService>;
  let attendanceService: jasmine.SpyObj<AttendanceManagementService>;
  let workstationService: jasmine.SpyObj<WorkstationService>;
  let alertService: jasmine.SpyObj<AlertService>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    applicationFormService = jasmine.createSpyObj<ApplicationFormService>(
      'ApplicationFormService',
      ['fetchEmployeeProfiles', 'fetchEmployeeProfileDetailsInBatches', 'fetchEmployeeRosterList'],
    );
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([
      {
        EmployeeCode: 'EMP-001',
        EmployeeName: 'Ayesha Khan',
        Department: 'Finance',
        EmployeeNature: '',
        Designation: 'Analyst',
        ReportingManager: '',
        EmploymentType: '',
        EmploymentStatus: '',
        EmploymentCategory: '',
        status: '',
        ExtEmpNo: '4023',
        detail: {
          hrSettings: { attendanceShiftManagement: 'Yes' },
          remuneration: { overTimeApplicable: 'Yes', basicSalary: '30,000' },
        } as ApplicationFormDetail,
      },
      {
        EmployeeCode: 'EMP-002',
        EmployeeName: 'Bilal Ahmed',
        Department: 'Operations',
        EmployeeNature: '',
        Designation: 'Operator',
        ReportingManager: '',
        EmploymentType: '',
        EmploymentStatus: '',
        EmploymentCategory: '',
        status: '',
        detail: {
          hrSettings: { attendanceShiftManagement: 'No' },
          remuneration: { overTimeApplicable: 'Yes' },
        } as ApplicationFormDetail,
      },
      {
        EmployeeCode: 'EMP-003',
        EmployeeName: 'Sara Ali',
        Department: 'HR',
        EmployeeNature: '',
        Designation: 'Coordinator',
        ReportingManager: '',
        EmploymentType: '',
        EmploymentStatus: '',
        EmploymentCategory: '',
        status: '',
        detail: {
          hrSettings: { attendanceShiftManagement: 'Yes' },
          remuneration: { overTimeApplicable: 'No' },
        } as ApplicationFormDetail,
      },
    ]));
    applicationFormService.fetchEmployeeProfileDetailsInBatches.and.returnValue(of([]));
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([]));
    employeeShiftAllocationService = jasmine.createSpyObj<EmployeeShiftAllocationService>(
      'EmployeeShiftAllocationService',
      ['fetchShiftAllocations'],
    );
    employeeShiftAllocationService.fetchShiftAllocations.and.returnValue(of([]));
    overtimeListService = jasmine.createSpyObj<OvertimeListService>(
      'OvertimeListService',
      [
        'fetchOvertimeList',
        'fetchOvertimeDailyDetailList',
        'saveOvertimeDailyDetail',
        'postOvertimeEmployee',
      ],
    );
    overtimeListService.fetchOvertimeList.and.returnValue(of([]));
    overtimeListService.fetchOvertimeDailyDetailList.and.returnValue(of([]));
    overtimeListService.saveOvertimeDailyDetail.and.returnValue(of({ success: true }));
    overtimeListService.postOvertimeEmployee.and.returnValue(of({}));
    attendanceService = jasmine.createSpyObj<AttendanceManagementService>(
      'AttendanceManagementService',
      ['fetchRosterAttendance', 'fetchEmployeeRosterAttendance'],
    );
    attendanceService.fetchRosterAttendance.and.returnValue(of(new Map()));
    attendanceService.fetchEmployeeRosterAttendance.and.returnValue(of(new Map()));
    workstationService = jasmine.createSpyObj<WorkstationService>(
      'WorkstationService',
      ['fetchWorkstations'],
    );
    workstationService.fetchWorkstations.and.returnValue(of([]));
    alertService = jasmine.createSpyObj<AlertService>(
      'AlertService',
      ['error', 'success'],
    );
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);

    await TestBed.configureTestingModule({
      imports: [AddOvertimeComponent],
      providers: [
        { provide: ApplicationFormService, useValue: applicationFormService },
        { provide: EmployeeShiftAllocationService, useValue: employeeShiftAllocationService },
        { provide: OvertimeListService, useValue: overtimeListService },
        { provide: AttendanceManagementService, useValue: attendanceService },
        { provide: WorkstationService, useValue: workstationService },
        { provide: AlertService, useValue: alertService },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AddOvertimeComponent);
    fixture.detectChanges();
  });

  it('displays only employees with shift and overtime applicability set to Yes', () => {
    expect(applicationFormService.fetchEmployeeProfiles).toHaveBeenCalled();
    expect(attendanceService.fetchRosterAttendance).toHaveBeenCalledTimes(1);
    expect(attendanceService.fetchEmployeeRosterAttendance).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Ayesha Khan');
    expect(fixture.nativeElement.textContent).toContain('Hours Beyond Shift');
    expect(fixture.nativeElement.textContent).toContain('Total Ordinary Hours');
    expect(fixture.nativeElement.textContent).toContain('Total Special Hours');
    expect(fixture.nativeElement.textContent).toContain('Total Overtime Amount');
    expect(fixture.nativeElement.textContent).toContain('Total Special Overtime');
  });

  it('shows a success alert when saving daily overtime details', () => {
    const component = fixture.componentInstance;
    const employee = component.employees()[0];
    component.dailyDetailsEmployeeKey.set(component.employeeKey(employee));
    fixture.detectChanges();

    const saveButton = fixture.nativeElement.querySelector(
      '.add-overtime-daily-modal__save',
    ) as HTMLButtonElement;
    expect(saveButton).not.toBeNull();
    saveButton.click();

    expect(alertService.success).toHaveBeenCalledWith(
      'Daily Overtime Details Saved',
      'Daily overtime details are up to date.',
    );
    expect(fixture.nativeElement.textContent).not.toContain('Bilal Ahmed');
    expect(fixture.nativeElement.textContent).not.toContain('Sara Ali');
    expect(fixture.nativeElement.querySelectorAll('tbody input[type="checkbox"]').length).toBe(1);
  });

  it('opens daily details in a modal and closes it from the modal control', () => {
    const viewDetailsButton = fixture.nativeElement.querySelector(
      '.add-overtime-details-toggle',
    ) as HTMLButtonElement;
    viewDetailsButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.add-overtime-daily-details-row')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('No shift or attendance details found for this month.');

    const closeButton = fixture.nativeElement.querySelector(
      '[aria-label="Close daily overtime details"]',
    ) as HTMLButtonElement;
    closeButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('hydrates daily shift, punch, and overtime details for the month and reuses the cache', () => {
    const component = fixture.componentInstance;
    const employee = component.employees()[0];
    expect(component.totalDowntimeAmount(employee)).toBe('—');
    expect(component.totalOvertimeAmount(employee)).toBe('—');
    const attendance: AttendanceDailyRecord = {
      EmployeeId: employee.EmployeeCode,
      EmployeeName: employee.EmployeeName,
      AttendanceDate: '2026-10-12',
      PunchIn: '2026-10-12T09:00:00',
      PunchOut: '2026-10-12T19:00:00',
      PunchInDevice: '',
      PunchOutDevice: '',
      WorkingMinutes: 600,
      WorkingHours: '10h',
      AttendanceStatus: 'Present',
      PunchCount: 2,
      Punches: [],
    };
    const shortDayAttendance: AttendanceDailyRecord = {
      ...attendance,
      AttendanceDate: '2026-10-13',
      PunchIn: '2026-10-13T09:00:00',
      PunchOut: '2026-10-13T16:00:00',
      WorkingMinutes: 420,
      WorkingHours: '7h',
    };
    (component as any).rosterRecords = [
      {
        employee_id: employee.EmployeeCode,
        shift_date: '2026-10-12',
        shift: '1',
      },
      {
        employee_id: employee.EmployeeCode,
        shift_date: '2026-10-13',
        shift: '1',
      },
    ];
    (component as any).shiftAllocations = [{
      id: '1',
      name: 'Morning',
      code: 'M',
      shift: 'Morning',
      startTime: '09:00',
      endTime: '17:00',
    }];
    attendanceService.fetchRosterAttendance.and.returnValue(of(new Map([
      [`${employee.EmployeeCode.toLocaleLowerCase()}|2026-10-12`, attendance],
      [`${employee.EmployeeCode.toLocaleLowerCase()}|2026-10-13`, shortDayAttendance],
    ])));

    component.onMonthChange('2026-10');
    component.toggleDailyDetails(employee);
    fixture.detectChanges();

    expect(component.overtimeHours(employee)).toBe('2h');
    expect(component.totalOvertimeAmount(employee)).toBe('288.46');
    expect(component.totalDowntimeAmount(employee)).toBe('144.23');
    expect(attendanceService.fetchRosterAttendance).toHaveBeenCalledWith(
      jasmine.arrayContaining([employee]),
      '2026-10-01',
      '2026-10-31',
    );
    expect(attendanceService.fetchEmployeeRosterAttendance).not.toHaveBeenCalled();
    expect(overtimeListService.fetchOvertimeDailyDetailList).toHaveBeenCalledWith({ month: '2026-10' });
    expect(fixture.nativeElement.textContent).toContain('9:00:00 AM');
    expect(fixture.nativeElement.textContent).toContain('7:00:00 PM');
    expect(fixture.nativeElement.textContent).toContain('Morning (1)');
    expect(fixture.nativeElement.textContent).toContain('10h');
    expect(fixture.nativeElement.textContent).toContain('2h');
    expect(component.totalDowntimeAmount(employee)).toBe('144.23');
    expect(component.totalOvertimeAmount(employee)).toBe('288.46');
    expect(fixture.nativeElement.textContent).toContain('Approved hours');
    expect(fixture.nativeElement.textContent).toContain('Approved Ordinary Hours');
    expect(fixture.nativeElement.textContent).toContain('Approved Special Hours');
    expect(fixture.nativeElement.textContent).toContain('Downtime');
    expect(fixture.nativeElement.textContent).toContain('Approved down time Hours');
    expect(fixture.nativeElement.textContent).toContain('Downtime Rate');
    expect(fixture.nativeElement.textContent).toContain('Regular Rate');
    expect(fixture.nativeElement.textContent).toContain('Special Rate');
    expect(fixture.nativeElement.textContent).toContain('Total Ordinary Overtime');
    expect(fixture.nativeElement.textContent).toContain('Total Special Overtime');
    expect(fixture.nativeElement.textContent).toContain('144.23');
    expect(fixture.nativeElement.textContent).toContain('144.23');
    expect(fixture.nativeElement.textContent).toContain('288.46');
    const dailyRows = fixture.nativeElement.querySelectorAll(
      '.add-overtime-daily-details tbody tr',
    ) as NodeListOf<HTMLTableRowElement>;
    expect(dailyRows).toHaveSize(2);
    expect(dailyRows[1].cells[6].textContent?.trim()).toBe('0h');
    expect(dailyRows[1].cells[8].textContent?.trim()).toBe('1h');
    expect(dailyRows[1].cells[16].textContent?.trim()).toBe('144.23');
    expect(dailyRows[1].cells[17].textContent?.trim()).toBe('0.00');
    const dailyTotals = fixture.nativeElement.querySelectorAll(
      '.add-overtime-daily-details tfoot tr.add-overtime-daily-total',
    ) as NodeListOf<HTMLTableRowElement>;
    expect(dailyTotals[0].cells[0].textContent?.trim()).toBe('Total Ordinary Overtime');
    expect(dailyTotals[0].cells[1].textContent?.trim()).toBe('288.46');
    expect(dailyTotals[1].cells[0].textContent?.trim()).toBe('Total Special Overtime');
    expect(dailyTotals[1].cells[2].textContent?.trim()).toBe('0.00');
    const dailyHoursTotal = fixture.nativeElement.querySelector(
      '.add-overtime-daily-hours-total',
    ) as HTMLTableRowElement;
    expect(dailyHoursTotal).not.toBeNull();
    expect(dailyHoursTotal.cells[2].textContent?.trim()).toBe('16h');
    expect(dailyHoursTotal.cells[5].textContent?.trim()).toBe('17h');
    expect(dailyHoursTotal.cells[7].textContent?.trim()).toBe('2h');
    expect(dailyHoursTotal.cells[8].textContent?.trim()).toBe('2h');
    expect(dailyHoursTotal.cells[9].textContent?.trim()).toBe('2h');
    expect(dailyHoursTotal.cells[10].textContent?.trim()).toBe('0h');
    expect(dailyHoursTotal.cells[11].textContent?.trim()).toBe('1h');
    expect(dailyHoursTotal.cells[12].textContent?.trim()).toBe('1h');
    expect(dailyHoursTotal.cells[17].textContent?.trim()).toBe('0.00');

    const approvedHoursInput = fixture.nativeElement.querySelector(
      '[name="approved-hours-EMP-001-2026-10-12"]',
    ) as HTMLInputElement;
    const approvedOrdinaryInput = fixture.nativeElement.querySelector(
      '[name="approved-ordinary-hours-EMP-001-2026-10-12"]',
    ) as HTMLInputElement;
    const approvedSpecialInput = fixture.nativeElement.querySelector(
      '[name="approved-special-hours-EMP-001-2026-10-12"]',
    ) as HTMLInputElement;
    expect(approvedOrdinaryInput.readOnly).toBeTrue();
    expect(approvedOrdinaryInput.value).toBe(approvedHoursInput.placeholder);
    expect(approvedSpecialInput.readOnly).toBeTrue();
    expect(approvedSpecialInput.value).toBe('0');

    component.onApprovedDowntimeHoursChange(employee, '2026-10-13', '0.5');
    fixture.detectChanges();
    expect(component.totalDowntimeAmount(employee)).toBe('72.12');
    const approvedDowntimeInput = fixture.nativeElement.querySelector(
      '[name="approved-downtime-hours-EMP-001-2026-10-13"]',
    ) as HTMLInputElement;
    expect(approvedDowntimeInput.value).toBe('0.5');

    component.onApprovedHoursChange(employee, '2026-10-12', '3.5');
    fixture.detectChanges();
    expect(approvedOrdinaryInput.value).toBe('3.5');
    component.onSpecialRateChange(employee, '2026-10-12', '200');
    fixture.detectChanges();

    expect(approvedOrdinaryInput.value).toBe('');
    expect(approvedSpecialInput.value).toBe('3.5');
    expect(component.overtimeHours(employee)).toBe('3h 30m');
    expect(component.totalOvertimeAmount(employee)).toBe('700.00');
    expect(fixture.nativeElement.textContent).toContain('700.00');

    component.onApprovedHoursChange(employee, '2026-10-12', null);
    expect(component.overtimeHours(employee)).toBe('2h');
    component.onSpecialRateChange(employee, '2026-10-12', null);
    fixture.detectChanges();
    expect(approvedSpecialInput.value).toBe('0');
    expect(component.totalOvertimeAmount(employee)).toBe('288.46');
    expect(fixture.nativeElement.textContent).toContain('288.46');

    component.toggleDailyDetails(employee);
    component.toggleDailyDetails(employee);
    expect(attendanceService.fetchEmployeeRosterAttendance).toHaveBeenCalledTimes(1);
  });

  it('loads saved daily fields and autosaves edited values with the API payload mapping', () => {
    jasmine.clock().install();
    try {
      const component = fixture.componentInstance;
      const employee = component.employees()[0];
      const attendance: AttendanceDailyRecord = {
        EmployeeId: employee.EmployeeCode,
        EmployeeName: employee.EmployeeName,
        AttendanceDate: '2026-10-12',
        PunchIn: '2026-10-12T09:00:00',
        PunchOut: '2026-10-12T19:00:00',
        PunchInDevice: '',
        PunchOutDevice: '',
        WorkingMinutes: 600,
        WorkingHours: '10h',
        AttendanceStatus: 'Present',
        PunchCount: 2,
        Punches: [],
      };
      (component as any).rosterRecords = [
        {
          employee_id: employee.EmployeeCode,
          shift_date: '2026-10-12',
          shift: '1',
        },
        {
          employee_id: employee.EmployeeCode,
          shift_date: '2026-10-04',
          shift: 'off',
        },
      ];
      (component as any).shiftAllocations = [{
        id: '1',
        name: 'Morning',
        code: 'M',
        shift: 'Morning',
        startTime: '09:00',
        endTime: '17:00',
      }];
      attendanceService.fetchEmployeeRosterAttendance.and.returnValue(of(new Map([
        [`${employee.EmployeeCode.toLocaleLowerCase()}|2026-10-12`, attendance],
      ])));
      attendanceService.fetchRosterAttendance.and.returnValue(of(new Map([
        [`${employee.EmployeeCode.toLocaleLowerCase()}|2026-10-12`, attendance],
      ])));
      overtimeListService.fetchOvertimeDailyDetailList.and.returnValue(of([{
        employee_code: employee.EmployeeCode,
        attendance_date: '2026-10-04',
        cpl_check: true,
        approved_hours: 0,
        approved_downtime_hours: 0,
        special_rate: null,
      }, {
        employee_code: employee.EmployeeCode,
        attendance_date: '2026-10-12',
        cpl_check: false,
        approved_hours: 1.25,
        approved_special_hours: 0.5,
        approved_downtime_hours: 0.5,
        special_rate: 250,
      }]));

      component.onMonthChange('2026-10');
      expect(component.overtimeHours(employee)).toBe('1h 15m');
      expect(component.totalOvertimeAmount(employee)).toBe('312.50');
      expect((component as any).overtimeAmountForPosting(employee)).toBe(312.5);
      expect(component.totalOrdinaryOvertimeAmount(employee)).toBe('0.00');
      expect(component.totalSpecialOvertimeAmount(employee)).toBe('312.50');
      expect(component.employees()[0].calculatedOrdinaryOvertimeHours).toBe('0h');
      expect(component.employees()[0].calculatedSpecialOvertimeHours).toBe('1h 15m');
      expect(component.employees()[0].calculatedSpecialOvertimeAmount).toBe(312.5);
      const dailyDetail = component.dailyDetails().find((detail) => detail.date === '2026-10-12');
      expect(dailyDetail).toBeDefined();
      expect(component.dailyOrdinaryOvertimeTotal(dailyDetail!)).toBe('0.00');
      expect(component.dailySpecialOvertimeTotal(dailyDetail!)).toBe('312.50');
      expect(component.totalDailyOrdinaryOvertimeAmount()).toBe('0.00');
      expect(component.totalDailySpecialOvertimeAmount()).toBe('312.50');
      expect(component.totalDowntimeAmount(employee)).toBe('72.12');
      expect(component.cplAvailed(component.employees()[0])).toBe('1');
      component.toggleDailyDetails(employee);
      fixture.detectChanges();

      expect(overtimeListService.fetchOvertimeDailyDetailList).toHaveBeenCalledWith({ month: '2026-10' });
      expect(component.dailyDetails().find((detail) => detail.date === '2026-10-12')).toEqual(jasmine.objectContaining({
        cplChecked: false,
        approvedHours: '1.25',
        approvedDowntimeHours: '0.5',
        specialRate: '250',
      }));
      expect(component.overtimeHours(employee)).toBe('1h 15m');
      expect(component.totalOvertimeAmount(employee)).toBe('312.50');
      expect(component.totalDowntimeAmount(employee)).toBe('72.12');
      expect(component.cplAvailed(component.employees()[0])).toBe('1');
      expect(component.employees()[0].calculatedDowntimeHours).toBe('30m');
      const dailyHoursTotal = fixture.nativeElement.querySelector(
        '.add-overtime-daily-hours-total',
      ) as HTMLTableRowElement;
      expect(dailyHoursTotal.cells[9].textContent?.trim()).toBe('0h');
      expect(dailyHoursTotal.cells[10].textContent?.trim()).toBe('1h 15m');
      expect(dailyHoursTotal.cells[17].textContent?.trim()).toBe('312.50');

      component.onApprovedHoursChange(employee, '2026-10-12', '2.5');
      component.onApprovedDowntimeHoursChange(employee, '2026-10-12', '0');
      component.onSpecialRateChange(employee, '2026-10-12', '275');
      expect(component.employees()[0].calculatedOrdinaryOvertimeHours).toBe('0h');
      expect(component.employees()[0].calculatedSpecialOvertimeHours).toBe('2h 30m');
      expect(component.employees()[0].calculatedSpecialOvertimeAmount).toBe(687.5);
      expect(component.totalOvertimeAmount(employee)).toBe('687.50');
      jasmine.clock().tick(351);

      expect(overtimeListService.saveOvertimeDailyDetail).toHaveBeenCalledOnceWith({
        employee_code: employee.EmployeeCode,
        attendance_date: '2026-10-12',
        cpl_check: false,
        approved_hours: 2.5,
        approved_ordinary_hours: null,
        approved_special_hours: 2.5,
        total_ordinary_hours: 0,
        total_special_hours: 2.5,
        total_overtime_hours: 2.5,
        total_special_overtime: 687.5,
        approved_downtime_hours: 0,
        special_rate: 275,
      });

      component.onApprovedHoursChange(employee, '2026-10-12', '3');
      window.dispatchEvent(new Event('blur'));
      expect(overtimeListService.saveOvertimeDailyDetail).toHaveBeenCalledTimes(2);
      expect(overtimeListService.saveOvertimeDailyDetail.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
        approved_hours: 3,
        total_ordinary_hours: 0,
        total_special_hours: 3,
        total_overtime_hours: 3,
        total_special_overtime: 825,
      }));
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('paginates eligible employees and resets to the first page when searching', () => {
    const component = fixture.componentInstance;
    const employee = component.employees()[0];
    component.employees.set(Array.from({ length: 26 }, (_, index) => ({
      ...employee,
      EmployeeCode: `EMP-${String(index + 1).padStart(3, '0')}`,
      EmployeeName: `Employee ${index + 1}`,
    })));
    fixture.detectChanges();

    expect(component.totalPages()).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.add-overtime-table tbody tr')).toHaveSize(25);

    const nextButton = [...fixture.nativeElement.querySelectorAll('.add-overtime-pagination__controls > button')]
      .find((button: HTMLButtonElement) => button.textContent.trim() === 'Next') as HTMLButtonElement;
    nextButton.click();
    fixture.detectChanges();

    expect(component.activePage()).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.add-overtime-table tbody tr')).toHaveSize(1);
    expect(fixture.nativeElement.textContent).toContain('Showing 26 to 26 of 26 employees');
    expect(fixture.nativeElement.textContent).toContain('Employee 26');

    component.onSearchChange('Employee');
    fixture.detectChanges();
    expect(component.activePage()).toBe(1);
    expect(fixture.nativeElement.querySelectorAll('.add-overtime-table tbody tr')).toHaveSize(25);
  });

  it('still displays eligible employees when roster or workstation data cannot be loaded', () => {
    applicationFormService.fetchEmployeeRosterList.and.returnValue(
      throwError(() => new Error('Roster endpoint unavailable')),
    );
    workstationService.fetchWorkstations.and.returnValue(
      throwError(() => new Error('Workstations endpoint unavailable')),
    );

    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.filteredEmployees().map((employee) => employee.EmployeeCode))
      .toContain('EMP-001');
    expect(fixture.nativeElement.textContent).toContain('Ayesha Khan');
    expect(fixture.componentInstance.employees()[0].shiftHours).toBeNull();
    expect(fixture.componentInstance.employees()[0].calculatedOvertimeHours).toBeNull();
  });

  it('filters eligible employees by department and combines the selection with search', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      EmployeeCode: 'EMP-004',
      EmployeeName: 'Mariam Noor',
      Department: 'Operations',
    };
    component.employees.update((employees) => [...employees, employee]);
    fixture.detectChanges();

    const departmentFilter = fixture.nativeElement.querySelector(
      '[name="department-filter"]',
    ) as HTMLSelectElement;
    expect([...departmentFilter.options].map((option) => option.textContent?.trim())).toEqual([
      'All departments',
      'Finance',
      'Operations',
    ]);

    component.onDepartmentChange('Operations');
    fixture.detectChanges();
    expect(component.filteredEmployees().map((item) => item.EmployeeCode)).toEqual(['EMP-004']);
    expect(fixture.nativeElement.textContent).toContain('Mariam Noor');
    expect(fixture.nativeElement.textContent).not.toContain('Ayesha Khan');

    component.onSearchChange('Ayesha');
    fixture.detectChanges();
    expect(component.filteredEmployees()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('No employees match your filters.');
  });

  it('uses the selected month for attendance hours', () => {
    fixture.componentInstance.onMonthChange('2026-10');

    expect(fixture.componentInstance.selectedMonth()).toBe('2026-10');
    expect(attendanceService.fetchRosterAttendance).toHaveBeenCalledWith(
      jasmine.arrayContaining([jasmine.objectContaining({ EmployeeCode: 'EMP-001' })]),
      '2026-10-01',
      '2026-10-31',
    );
  });

  it('displays a month filter without overtime range date filters or the range overtime column', () => {
    const monthFilter = fixture.nativeElement.querySelector('[name="hours-month"]') as HTMLInputElement;
    expect(monthFilter.type).toBe('month');
    expect(fixture.nativeElement.textContent).toContain('Overtime Hours (Month Total)');
    expect(fixture.nativeElement.textContent).toContain('Add OT');
    expect(fixture.nativeElement.querySelector('[name="overtime-from-date"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[name="overtime-to-date"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Overtime in Range');
  });

  it('displays Fixed OT Hours as 00 and prevents editing', () => {
    const fixedOtHoursInput = fixture.nativeElement.querySelector(
      '[name="fixed-ot-hours"]',
    ) as HTMLInputElement;

    expect(fixedOtHoursInput.value).toBe('00');
    expect(fixedOtHoursInput.readOnly).toBe(true);
  });

  it('shows the loading indicator in the working-hours cell only', () => {
    fixture.componentInstance.hoursLoading.set(true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.add-overtime-hours-loader')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.add-overtime-empty')).toBeNull();
  });

  it('tracks employee checkbox selections while filtering the list', () => {
    const checkbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedEmployeeKeys().has('EMP-001')).toBe(true);

    fixture.componentInstance.onSearchChange('missing');
    fixture.detectChanges();
    fixture.componentInstance.onSearchChange('ayesha');
    fixture.detectChanges();

    const filteredCheckbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    expect(filteredCheckbox.checked).toBe(true);
  });

  it('selects all visible eligible employees with the header checkbox', () => {
    const component = fixture.componentInstance;
    component.employees.set([
      { ...component.employees()[0], EmployeeCode: 'EMP-004', EmployeeName: 'Mariam Noor', Department: 'Finance' },
      { ...component.employees()[0], EmployeeCode: 'EMP-005', EmployeeName: 'Nadia Ali', Department: 'Finance' },
      { ...component.employees()[0], EmployeeCode: 'EMP-006', EmployeeName: 'Farhan Khan', Department: 'Finance', flag: '1' },
    ]);
    fixture.detectChanges();

    const selectAllCheckbox = fixture.nativeElement.querySelector(
      '.add-overtime-table__selection-heading input',
    ) as HTMLInputElement;
    selectAllCheckbox.checked = true;
    selectAllCheckbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(component.selectedEmployeeKeys().has('EMP-004')).toBeTrue();
    expect(component.selectedEmployeeKeys().has('EMP-005')).toBeTrue();
    expect(component.selectedEmployeeKeys().has('EMP-006')).toBeFalse();
  });

  it('sums only each day\'s positive overtime while retaining monthly working and shift hours', () => {
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([{
      EmployeeCode: 'EMP-001',
      EmployeeName: 'Ayesha Khan',
      Department: 'Finance',
      EmployeeNature: '',
      Designation: 'Analyst',
      ReportingManager: '',
      EmploymentType: '',
      EmploymentStatus: '',
      EmploymentCategory: '',
      status: '',
      ExtEmpNo: '9999',
      detail: {
        hrSettings: { attendanceShiftManagement: 'Yes' },
        remuneration: { overTimeApplicable: 'Yes', basicSalary: '30,000' },
        loginDetails: { legacyCode: '4023' },
      } as ApplicationFormDetail,
    }]));
    const monthStart = '2026-10-01';
    const secondWorkedDate = '2026-10-02';
    const punchOnlyDate = '2026-10-03';
    const outsideWorkedDate = '2026-11-03';
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([{
      employee_id: 'EMP-001',
      employee_name: 'Ayesha Khan',
      department: 'Finance',
      designation: 'Analyst',
      employment_status: 'Active',
      shift_date: monthStart,
      shift: '1',
      role: '',
      hub: '',
      note: null,
    }, {
      employee_id: 'EMP-001',
      employee_name: 'Ayesha Khan',
      department: 'Finance',
      designation: 'Analyst',
      employment_status: 'Active',
      shift_date: secondWorkedDate,
      shift: '2',
      role: '',
      hub: '',
      note: null,
    }, {
      employee_id: 'EMP-001',
      employee_name: 'Ayesha Khan',
      department: 'Finance',
      designation: 'Analyst',
      employment_status: 'Active',
      shift_date: punchOnlyDate,
      shift: '1',
      role: '',
      hub: '',
      note: null,
    }]));
    workstationService.fetchWorkstations.and.returnValue(of([{
      id: '1',
      name: 'Morning',
      code: 'M',
      officeInTime: '09:00',
      officeOutTime: '17:30',
      inGraceMinutes: 0,
      outGraceMinutes: 0,
      shift: 'Morning',
      description: '',
      status: 1,
    }]));
    employeeShiftAllocationService.fetchShiftAllocations.and.returnValue(of([
      {
        id: '1',
        name: 'Morning',
        code: '',
        shift: '',
        startTime: '09:00',
        endTime: '17:30',
      },
      {
        id: '2',
        name: 'Evening',
        code: '',
        shift: '',
        startTime: '10:00',
        endTime: '18:00',
      },
    ]));
    const attendanceForDay = (date: string, workingMinutes: number): AttendanceDailyRecord => ({
      EmployeeId: 'EMP-001',
      EmployeeName: 'Ayesha Khan',
      AttendanceDate: date,
      PunchIn: workingMinutes > 0 ? `${date}T09:00:00` : '',
      PunchOut: workingMinutes > 0 ? `${date}T18:00:00` : '',
      PunchInDevice: '',
      PunchOutDevice: '',
      WorkingMinutes: workingMinutes,
      WorkingHours: '',
      AttendanceStatus: 'Present',
      PunchCount: 1,
      Punches: [],
    });
    attendanceService.fetchRosterAttendance.and.returnValue(of(new Map([
      [`emp-001|${monthStart}`, attendanceForDay(monthStart, 600)],
      [`emp-001|${secondWorkedDate}`, attendanceForDay(secondWorkedDate, 420)],
      [`emp-001|${punchOnlyDate}`, attendanceForDay(punchOnlyDate, 0)],
      ['emp-001|2026-10-04', attendanceForDay('2026-10-04', 0)],
      [`emp-001|${outsideWorkedDate}`, attendanceForDay(outsideWorkedDate, 1200)],
    ])));

    fixture.componentInstance.onMonthChange('2026-10');
    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(attendanceService.fetchRosterAttendance).toHaveBeenCalledWith(
      jasmine.arrayContaining([jasmine.objectContaining({ EmployeeCode: 'EMP-001' })]),
      '2026-10-01',
      '2026-10-31',
    );
    expect(fixture.componentInstance.employees()[0].workingHours).toBe('17h');
    expect(fixture.componentInstance.employees()[0].shiftHours).toBe('25h');
    expect(fixture.componentInstance.employees()[0].calculatedOvertimeHours).toBe('1h 30m');
    expect(fixture.componentInstance.employees()[0].calculatedOrdinaryOvertimeHours).toBe('1h 30m');
    expect(fixture.componentInstance.employees()[0].calculatedSpecialOvertimeHours).toBe('0h');
    expect(fixture.componentInstance.employees()[0].calculatedSpecialOvertimeAmount).toBe(0);
    expect(fixture.componentInstance.employees()[0].calculatedOvertimeAmount).toBe(216.35);
    expect(fixture.componentInstance.employees()[0].calculatedDowntimeHours).toBe('9h 30m');
    expect(fixture.componentInstance.employees()[0].calculatedDowntimeAmount).toBe(1370.19);
    expect(fixture.nativeElement.textContent).toContain('17h');
    expect(fixture.nativeElement.textContent).toContain('25h');
    expect(fixture.nativeElement.textContent).toContain('1h 30m');
  });

  it('uses the latest roster shift when duplicate assignments exist for a date', () => {
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([{
      EmployeeCode: 'EMP-001',
      EmployeeName: 'Ayesha Khan',
      Department: 'Finance',
      EmployeeNature: '',
      Designation: 'Analyst',
      ReportingManager: '',
      EmploymentType: '',
      EmploymentStatus: '',
      EmploymentCategory: '',
      status: '',
      detail: {
        hrSettings: { attendanceShiftManagement: 'Yes' },
        remuneration: { overTimeApplicable: 'Yes', basicSalary: '30,000' },
      } as ApplicationFormDetail,
    }]));
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([
      {
        id: '24',
        updated_at: '2026-10-02T10:00:00',
        employee_id: 'EMP-001',
        employee_name: 'Ayesha Khan',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: '2026-10-01',
        shift: '2',
        role: '',
        hub: '',
        note: null,
      },
      {
        id: '12',
        updated_at: '2026-10-01T10:00:00',
        employee_id: 'EMP-001',
        employee_name: 'Ayesha Khan',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: '2026-10-01',
        shift: '1',
        role: '',
        hub: '',
        note: null,
      },
    ]));
    employeeShiftAllocationService.fetchShiftAllocations.and.returnValue(of([
      {
        id: '1',
        name: 'Old Shift',
        code: '',
        shift: '',
        startTime: '09:00',
        endTime: '17:00',
      },
      {
        id: '2',
        name: 'Updated Shift',
        code: '',
        shift: '',
        startTime: '09:00',
        endTime: '16:00',
      },
    ]));
    attendanceService.fetchRosterAttendance.and.returnValue(of(new Map([
      ['emp-001|2026-10-01', {
        EmployeeId: 'EMP-001',
        EmployeeName: 'Ayesha Khan',
        AttendanceDate: '2026-10-01',
        PunchIn: '',
        PunchOut: '',
        PunchInDevice: '',
        PunchOutDevice: '',
        WorkingMinutes: 540,
        WorkingHours: '9h',
        AttendanceStatus: 'Present' as const,
        PunchCount: 1,
        Punches: [],
      }],
    ])));

    fixture.componentInstance.onMonthChange('2026-10');
    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.employees()[0].shiftHours).toBe('7h');
    expect(fixture.componentInstance.employees()[0].calculatedOvertimeHours).toBe('2h');
  });

  it('shows monthly overtime and downtime amounts before daily details are opened', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      calculatedOvertimeAmount: 216.35,
      calculatedOrdinaryOvertimeAmount: 216.35,
      calculatedSpecialOvertimeAmount: 0,
      calculatedDowntimeAmount: 1370.19,
    };

    expect(component.totalOrdinaryOvertimeAmount(employee)).toBe('216.35');
    expect(component.totalSpecialOvertimeAmount(employee)).toBe('0.00');
    expect(component.totalOvertimeAmount(employee)).toBe('216.35');
    expect(component.totalDowntimeAmount(employee)).toBe('1370.19');
  });

  it('shows no overtime when working hours do not exceed shift hours', () => {
    expect(fixture.componentInstance.overtimeHours({
      ...fixture.componentInstance.employees()[0],
      workingHours: '7h 45m',
      shiftHours: '8h 30m',
    })).toBe('0h');
  });

  it('uses zero fixed OT hours by default', () => {
    const employee = fixture.componentInstance.employees()[0];
    const overtimeEmployee = {
      ...employee,
      workingHours: '300h',
      shiftHours: '100h',
      calculatedOvertimeHours: '200h',
    };

    expect(fixture.componentInstance.fixedOtHours()).toBe(0);
    expect(fixture.componentInstance.hoursBeyondShift(overtimeEmployee)).toBe(0);
    expect(fixture.componentInstance.additionalOvertimeHours(overtimeEmployee)).toBe(0);
  });

  it('uses Approved hours from daily details for Additional Hours to Cash', () => {
    const component = fixture.componentInstance;
    const employee = component.employees()[0];

    component.dailyDetailsEmployeeKey.set(component.employeeKey(employee));
    component.dailyDetails.set([
      {
        date: '2026-10-12',
        shift: 'Day',
        shiftHours: '8h',
        punchIn: '9:00 AM',
        punchOut: '7:00 PM',
        workingHours: '10h',
        cplChecked: false,
        overtimeHours: '10h',
        approvedHours: '4.25',
        downtimeHours: '0h',
        approvedDowntimeHours: '',
        regularRate: 144.23,
        specialRate: '',
        downtimeRate: 144.23,
      },
      {
        date: '2026-10-13',
        shift: 'Day',
        shiftHours: '8h',
        punchIn: '9:00 AM',
        punchOut: '6:00 PM',
        workingHours: '9h',
        cplChecked: false,
        overtimeHours: '1h',
        approvedHours: '1.75',
        downtimeHours: '0h',
        approvedDowntimeHours: '',
        regularRate: 144.23,
        specialRate: '',
        downtimeRate: 144.23,
      },
    ]);

    expect(component.additionalOvertimeHours(employee)).toBe(6);
    expect(component.cplHoursToCash(employee)).toBe(6);

    component.dailyDetails.set([]);
    expect(component.cplHoursToCash(employee)).toBe(0);
  });

  it('subtracts CPL claimable hours from Total Ordinary Hours and Hours to Cash', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      calculatedOvertimeHours: '15h',
      calculatedOrdinaryOvertimeHours: '10h',
      cplDaysOff: 1,
    };
    component.selectedMonth.set('2020-01');
    component.fixedOtHours.set(2);
    component.dailyDetailsEmployeeKey.set(component.employeeKey(employee));
    component.dailyDetails.set([{
      date: '2020-01-01',
      shift: 'Day',
      shiftHours: '8h',
      punchIn: '9:00 AM',
      punchOut: '7:00 PM',
      workingHours: '10h',
      overtimeHours: '2h',
      approvedHours: '10',
      downtimeHours: '0h',
      approvedDowntimeHours: '',
      regularRate: 100,
      specialRate: '',
      downtimeRate: 100,
    }, {
      date: '2020-01-02',
      shift: 'Day',
      shiftHours: '8h',
      punchIn: '9:00 AM',
      punchOut: '10:00 PM',
      workingHours: '13h',
      overtimeHours: '5h',
      approvedHours: '5',
      downtimeHours: '0h',
      approvedDowntimeHours: '',
      regularRate: 100,
      specialRate: '200',
      downtimeRate: 100,
    }]);

    expect(component.additionalOvertimeHours(employee)).toBe(8);
    expect(component.totalOrdinaryHours(employee)).toBe('2h');
    expect(component.totalOrdinaryOvertimeAmount(employee)).toBe('200.00');
    expect(component.cumulativeOTHours(employee)).toBe(7);
    expect(component.cplHoursToCash(employee)).toBe(0);
    expect(component.totalOrdinaryHours({ ...employee, cplDaysOff: 0 })).toBe('10h');
    expect(component.totalOrdinaryOvertimeAmount({ ...employee, cplDaysOff: 0 })).toBe('1000.00');
    expect(component.cplHoursToCash({ ...employee, cplDaysOff: 0 })).toBe(8);
    expect(component.totalOrdinaryHours({ ...employee, cplDaysOff: 2 })).toBe('0h');
  });

  it('shows totals for the daily modal hour fields', () => {
    const component = fixture.componentInstance;
    component.dailyDetails.set([
      {
        date: '2026-10-12',
        shift: 'Day',
        shiftHours: '8h',
        punchIn: '9:00 AM',
        punchOut: '7:00 PM',
        workingHours: '10h',
        cplChecked: false,
        overtimeHours: '2h',
        approvedHours: '1.5',
        downtimeHours: '0h',
        approvedDowntimeHours: '0.5',
        regularRate: 144.23,
        specialRate: '',
        downtimeRate: 144.23,
      },
      {
        date: '2026-10-13',
        shift: 'Day',
        shiftHours: '8h',
        punchIn: '9:00 AM',
        punchOut: '5:00 PM',
        workingHours: '7h',
        cplChecked: false,
        overtimeHours: '0h',
        approvedHours: '',
        downtimeHours: '1h',
        approvedDowntimeHours: '',
        regularRate: 144.23,
        specialRate: '',
        downtimeRate: 144.23,
      },
    ]);

    expect(component.totalDailyShiftHours()).toBe('16h');
    expect(component.totalDailyWorkingHours()).toBe('17h');
    expect(component.totalDailyOvertimeHours()).toBe('2h');
    expect(component.totalDailyApprovedHours()).toBe('1h 30m');
    expect(component.totalDailyDowntimeHours()).toBe('1h');
    expect(component.totalDailyApprovedDowntimeHours()).toBe('1h 30m');
  });

  it('shows zero downtime when both punches are missing', () => {
    const component = fixture.componentInstance;
    const detail = {
      date: `${component.selectedMonth()}-01`,
      shift: 'Day',
      shiftHours: '8h',
      punchIn: '—',
      punchOut: '—',
      workingHours: '0h',
      cplChecked: false,
      overtimeHours: '0h',
      approvedHours: '',
      downtimeHours: '0h',
      approvedDowntimeHours: '3',
      regularRate: 144.23,
      specialRate: '',
      downtimeRate: 144.23,
    };

    expect(component.effectiveDowntimeMinutes(detail)).toBe(0);
    expect(component.effectiveDowntimeHours(detail)).toBe('0h');
    expect(component.dailyDowntimeTotal(detail)).toBe('0.00');
  });

  it('shows zero downtime when either punch is missing', () => {
    const component = fixture.componentInstance;
    const baseDetail = {
      date: `${component.selectedMonth()}-01`,
      shift: 'Day',
      shiftHours: '8h',
      workingHours: '0h',
      cplChecked: false,
      overtimeHours: '0h',
      approvedHours: '',
      downtimeHours: '8h',
      approvedDowntimeHours: '3',
      regularRate: 144.23,
      specialRate: '',
      downtimeRate: 144.23,
    };

    for (const [punchIn, punchOut] of [['—', '6:00 PM'], ['9:00 AM', '—']]) {
      const detail = { ...baseDetail, punchIn, punchOut };
      expect(component.effectiveDowntimeMinutes(detail)).toBe(0);
      expect(component.effectiveDowntimeHours(detail)).toBe('0h');
      expect(component.dailyDowntimeTotal(detail)).toBe('0.00');
    }
  });

  it('subtracts 8 CPL hours per checked day and adds negative working hours to downtime', () => {
    const component = fixture.componentInstance;
    const detail = {
      date: `${component.selectedMonth()}-01`,
      shift: 'Off',
      shiftHours: '0h',
      punchIn: '9:00 AM',
      punchOut: '2:00 PM',
      workingHours: '5h',
      cplChecked: true,
      overtimeHours: '0h',
      approvedHours: '',
      downtimeHours: '3h',
      approvedDowntimeHours: '',
      regularRate: 144.23,
      specialRate: '',
      downtimeRate: 144.23,
    };

    expect(component.effectiveWorkingHours(detail)).toBe('-3h');
    expect(component.effectiveOvertimeMinutes(detail)).toBe(0);
    expect(component.effectiveDowntimeMinutes(detail)).toBe(180);
  });

  it('does not show CPL for assigned shifts or days with no assigned shift', () => {
    const component = fixture.componentInstance;
    const baseDetail = {
      date: `${component.selectedMonth()}-01`,
      shift: 'Off',
      shiftHours: '0h',
      punchIn: '—',
      punchOut: '—',
      workingHours: '0h',
      cplChecked: false,
      overtimeHours: '0h',
      approvedHours: '',
      downtimeHours: '0h',
      approvedDowntimeHours: '',
      regularRate: null,
      specialRate: '',
      downtimeRate: null,
    };

    expect(component.isCplEligible(baseDetail)).toBeTrue();
    expect(component.isCplEligible({ ...baseDetail, specialRate: '200' })).toBeFalse();
    expect(component.isCplEligible({ ...baseDetail, shift: 'Day', shiftHours: '8h' })).toBeFalse();
    expect(component.isCplEligible({ ...baseDetail, shift: 'No shift assigned', shiftHours: null })).toBeFalse();
  });

  it('increments and decrements CPL Availed without changing CPL Claimable', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      workingHours: '120h',
      shiftHours: '0h',
      calculatedOvertimeHours: '120h',
      cplAvailedDays: 0,
      cplDaysOff: 0,
    };
    const detail = {
      date: `${component.selectedMonth()}-01`,
      shift: 'Off',
      shiftHours: '0h',
      punchIn: '—',
      punchOut: '—',
      workingHours: '0h',
      cplChecked: false,
      overtimeHours: '0h',
      approvedHours: '',
      downtimeHours: '0h',
      approvedDowntimeHours: '',
      regularRate: null,
      specialRate: '',
      downtimeRate: null,
    };

    component.employees.set([employee]);
    component.dailyDetailsEmployeeKey.set(component.employeeKey(employee));
    component.dailyDetails.set([detail]);

    component.onCplChange(employee, detail.date, true);
    expect(component.employees()[0].cplAvailedDays).toBe(1);
    expect(component.employees()[0].cplDaysOff).toBe(0);

    component.onCplChange(employee, detail.date, false);
    expect(component.employees()[0].cplAvailedDays).toBe(0);
    expect(component.employees()[0].cplDaysOff).toBe(0);
  });

  it('does not read CPL Availed from application profile leave management', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      cplAvailedDays: 0,
      detail: {
        ...component.employees()[0].detail!,
        leaveManagement: [{
          leaveType: 'CPL',
          leavesAllocated: '4',
          leavesAvailed: '4',
          remainingLeave: '0',
        }],
      },
    };

    expect(component.cplAvailed(employee)).toBe('—');
  });

  it('excludes approved overtime hours with a special rate from additional hours to cash', () => {
    const component = fixture.componentInstance;
    const employee = component.employees()[0];
    const overtimeEmployee = {
      ...employee,
      workingHours: '128h',
      shiftHours: '8h',
      calculatedOvertimeHours: '120h',
      cplDaysOff: 0,
    };

    component.dailyDetailsEmployeeKey.set(component.employeeKey(overtimeEmployee));
    component.dailyDetails.set([{
      date: `${component.selectedMonth()}-01`,
      shift: 'Day',
      shiftHours: '8h',
      punchIn: '9:00 AM',
      punchOut: '5:00 PM',
      workingHours: '18h',
      overtimeHours: '10h',
      approvedHours: '10',
      downtimeHours: null,
      approvedDowntimeHours: '',
      regularRate: 144.23,
      specialRate: '200',
      downtimeRate: null,
    }]);

    expect(component.additionalOvertimeHours(overtimeEmployee)).toBe(0);
    expect(component.cplHoursToCash(overtimeEmployee)).toBe(0);
  });

  it('subtracts 8 hours from additional overtime for each CPL Days Off', () => {
    const employee = fixture.componentInstance.employees()[0];
    const overtimeEmployee = {
      ...employee,
      workingHours: '300h',
      shiftHours: '100h',
      calculatedOvertimeHours: '200h',
      cplDaysOff: 1,
    };

    expect(fixture.componentInstance.cplHoursToCash(overtimeEmployee)).toBe(0);
    expect(fixture.componentInstance.cumulativeOTHours(overtimeEmployee)).toBe(0);

    fixture.componentInstance.onCplDaysOffChange(overtimeEmployee, '20');
    expect(fixture.componentInstance.cplHoursToCash({
      ...overtimeEmployee,
      cplDaysOff: 20,
    })).toBe(0);
  });

  it('allows one CPL Day Off for 11.68 additional hours and leaves 3.68 hours to cash', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      workingHours: '110h',
      shiftHours: '0h',
      calculatedOvertimeHours: '110h',
      cplDaysOff: 0,
    };

    expect(component.cplHoursToCash(employee)).toBe(0);
    expect(component.maxCplDaysOff(employee)).toBe(0);

    component.onCplDaysOffChange(employee, '1');
    expect(component.employees()[0].cplDaysOff).toBe(0);

    const maximumCplDaysOffEmployee = {
      ...employee,
      workingHours: '115h 41m',
      calculatedOvertimeHours: '115h 41m',
    };
    expect(component.maxCplDaysOff(maximumCplDaysOffEmployee)).toBe(0);
    component.onCplDaysOffChange(maximumCplDaysOffEmployee, 1);
    expect(component.employees()[0].cplDaysOff).toBe(0);
    expect(component.cplHoursToCash({
      ...maximumCplDaysOffEmployee,
      cplDaysOff: component.employees()[0].cplDaysOff,
    })).toBe(0);
  });

  it('posts selected employees with hidden posted flag and marks successes Approved', () => {
    const month = fixture.componentInstance.selectedMonth();
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([{
      employee_id: 'EMP-001',
      employee_name: 'Ayesha Khan',
      department: 'Finance',
      designation: 'Analyst',
      employment_status: 'Active',
      shift_date: `${month}-01`,
      shift: '7',
      role: '',
      hub: '',
      note: null,
    }]));
    fixture.componentInstance.ngOnInit();
    fixture.componentInstance.employees.update((employees) => employees.map((employee) => ({
      ...employee,
      workingHours: '128h',
      shiftHours: '8h',
      calculatedOvertimeHours: '120h',
      calculatedOvertimeAmount: 17307.6,
      calculatedDowntimeHours: '2h 30m',
      calculatedDowntimeAmount: 302.43,
    })));
    fixture.componentInstance.onCplDaysOffChange(
      fixture.componentInstance.employees()[0],
      1,
    );
    fixture.detectChanges();

    const checkbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));

    fixture.componentInstance.postSelectedEmployees();
    fixture.detectChanges();

    const payload = overtimeListService.postOvertimeEmployee.calls.mostRecent().args[0];
    expect(payload[0]).toEqual(jasmine.objectContaining({
      employee_code: 'EMP-001',
      employee_name: 'Ayesha Khan',
      overtime_date: `${month}-01`,
      shift_id: '7',
      total_overtime_amount: 17307.6,
      total_down_time_hours: 2.5,
      total_down_time_amount: 302.43,
      working_hours: 128,
      hours_beyond_shift: 120,
      fixed_ot_hours: 0,
      cumulative_ot_hours: 112,
      cpl_hours_to_cash: 112,
      cpl_days_off: 1,
      shift_hours: 8,
      overtime_hours: 120,
      overtime_rate: 144.23,
      exceptional_ot: 120,
      flag: 1,
    }));
    expect(fixture.componentInstance.employees()[0].flag).toBe('1');
    expect(fixture.componentInstance.employees()[0].overtimeStatus).toBe('Approved');
    expect(fixture.componentInstance.filteredEmployees()).toHaveSize(0);
    expect(fixture.nativeElement.textContent).not.toContain('Ayesha Khan');
    expect(fixture.nativeElement.textContent).not.toContain('flag');
  });

  it('posts selected employees sequentially to avoid bursting the overtime API', () => {
    const component = fixture.componentInstance;
    const month = component.selectedMonth();
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([
      {
        employee_id: 'EMP-004',
        employee_name: 'Employee Four',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: `${month}-01`,
        shift: '7',
        role: '',
        hub: '',
        note: null,
      },
      {
        employee_id: 'EMP-005',
        employee_name: 'Employee Five',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: `${month}-01`,
        shift: '7',
        role: '',
        hub: '',
        note: null,
      },
    ]));
    component.ngOnInit();
    const [firstEmployee] = component.employees();
    const employees = ['EMP-004', 'EMP-005'].map((employeeCode) => ({
      ...firstEmployee,
      EmployeeCode: employeeCode,
      workingHours: '10h 30m',
      shiftHours: '8h',
      calculatedOvertimeHours: '2h 30m',
    }));
    component.employees.set(employees);
    component.selectedEmployeeKeys.set(new Set(['EMP-004', 'EMP-005']));

    const firstPost = new Subject<unknown>();
    const secondPost = new Subject<unknown>();
    overtimeListService.postOvertimeEmployee.and.returnValues(firstPost, secondPost);

    component.postSelectedEmployees();

    expect(overtimeListService.postOvertimeEmployee).toHaveBeenCalledTimes(1);
    firstPost.next({ success: true });
    firstPost.complete();
    expect(overtimeListService.postOvertimeEmployee).toHaveBeenCalledTimes(2);
    secondPost.next({ success: true });
    secondPost.complete();

    expect(component.employees().every((employee) => employee.flag === '1')).toBeTrue();
  });

  it('skips holiday roster markers and posts using the next assigned shift ID', () => {
    const month = fixture.componentInstance.selectedMonth();
    workstationService.fetchWorkstations.and.returnValue(of([{
      id: 7,
      name: 'Morning',
      code: 'M',
      officeInTime: '08:00',
      officeOutTime: '16:00',
      inGraceMinutes: 0,
      outGraceMinutes: 0,
      shift: 'Morning',
      description: 'Morning Shift',
      status: 1,
    }]));
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([
      {
        employee_id: 'EMP-001',
        employee_name: 'Ayesha Khan',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: `${month}-01`,
        shift: 'HOL',
        role: '',
        hub: '',
        note: null,
      },
      {
        employee_id: 'EMP-001',
        employee_name: 'Ayesha Khan',
        department: 'Finance',
        designation: 'Analyst',
        employment_status: 'Active',
        shift_date: `${month}-02`,
        shift: 'M',
        role: '',
        hub: '',
        note: null,
      },
    ]));
    fixture.componentInstance.ngOnInit();
    fixture.componentInstance.employees.update((employees) => employees.map((employee) => ({
      ...employee,
      workingHours: '10h 30m',
      shiftHours: '8h',
      calculatedOvertimeHours: '2h 30m',
    })));
    fixture.componentInstance.selectedEmployeeKeys.set(new Set(['EMP-001']));

    fixture.componentInstance.postSelectedEmployees();

    expect(overtimeListService.postOvertimeEmployee.calls.mostRecent().args[0][0].shift_id).toBe('7');
  });

  it('excludes employees with only holiday assignments from posting selection', () => {
    const month = fixture.componentInstance.selectedMonth();
    applicationFormService.fetchEmployeeRosterList.and.returnValue(of([{
      employee_id: 'EMP-001',
      employee_name: 'Ayesha Khan',
      department: 'Finance',
      designation: 'Analyst',
      employment_status: 'Active',
      shift_date: `${month}-01`,
      shift: 'HOL',
      role: '',
      hub: '',
      note: null,
    }]));
    fixture.componentInstance.ngOnInit();
    fixture.componentInstance.employees.update((employees) => employees.map((employee) => ({
      ...employee,
      workingHours: '10h 30m',
      shiftHours: '0h',
      calculatedOvertimeHours: '10h 30m',
    })));
    fixture.detectChanges();
    const employee = fixture.componentInstance.employees()[0];
    const checkbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    const selectAll = fixture.nativeElement.querySelector(
      '.add-overtime-table__selection-toggle input[type="checkbox"]',
    ) as HTMLInputElement;

    expect(fixture.componentInstance.isSelectableForPosting(employee)).toBe(false);
    expect(checkbox.disabled).toBe(true);
    expect(selectAll.disabled).toBe(true);
    expect(fixture.componentInstance.postEligibilityMessage(employee)).toBe('No shift assignment found for selected month');
    fixture.componentInstance.postSelectedEmployees();
    expect(overtimeListService.postOvertimeEmployee).not.toHaveBeenCalled();
  });

  it('does not post default hour values when the selected row has no monthly hours', () => {
    const employee = fixture.componentInstance.employees()[0];
    fixture.componentInstance.selectedEmployeeKeys.set(new Set([employee.EmployeeCode]));

    fixture.componentInstance.postSelectedEmployees();

    expect(overtimeListService.postOvertimeEmployee).not.toHaveBeenCalled();
    expect(fixture.componentInstance.employees()[0].flag).toBe('0');
  });

  it('does not allow zero-overtime employees to be selected or posted', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      workingHours: '8h',
      shiftHours: '8h',
      calculatedOvertimeHours: '0h',
    };
    component.employees.set([employee]);
    fixture.detectChanges();

    const checkbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    expect(component.filteredSelectableEmployees()).toHaveSize(0);
    expect(fixture.nativeElement.textContent).toContain('No overtime hours for selected month');

    component.selectedEmployeeKeys.set(new Set([employee.EmployeeCode]));
    component.postSelectedEmployees();

    expect(overtimeListService.postOvertimeEmployee).not.toHaveBeenCalled();
  });

  it('shows a failure reason beside an employee when the API rejects the post', () => {
    const component = fixture.componentInstance;
    const employee = {
      ...component.employees()[0],
      workingHours: '10h',
      shiftHours: '8h',
      calculatedOvertimeHours: '2h',
    };
    component.employees.set([employee]);
    component.postErrors.set({ [employee.EmployeeCode]: 'Post failed: Shift is closed.' });

    expect(component.postEligibilityMessage(employee)).toBe('Post failed: Shift is closed.');
  });

  it('does not post an employee when gross salary is missing', () => {
    const employee = fixture.componentInstance.employees()[0];
    fixture.componentInstance.employees.set([{
      ...employee,
      detail: {
        ...employee.detail,
        remuneration: { ...employee.detail?.remuneration, basicSalary: '' } as ApplicationFormDetail['remuneration'],
      } as ApplicationFormDetail,
    }]);
    fixture.componentInstance.selectedEmployeeKeys.set(new Set([employee.EmployeeCode]));
    applicationFormService.fetchEmployeeProfileDetailsInBatches.and.returnValue(of([{
      ...employee,
      detail: {
        ...employee.detail,
        remuneration: { ...employee.detail?.remuneration, basicSalary: '' },
      } as ApplicationFormDetail,
    }]));

    fixture.componentInstance.postSelectedEmployees();

    expect(overtimeListService.postOvertimeEmployee).not.toHaveBeenCalled();
    expect(fixture.componentInstance.employees()[0].flag).toBe('0');
  });

  it('does not show employees already present in the overtime list', () => {
    overtimeListService.fetchOvertimeList.and.returnValue(of([
      {
        id: 'overtime-1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: `${fixture.componentInstance.selectedMonth()}-01`,
          status: 'Pending',
        },
      },
    ]));

    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.employees()[0].overtimeStatus).toBe('Approved');
    expect(fixture.componentInstance.employees()[0].flag).toBe('1');
    expect(fixture.componentInstance.filteredEmployees()).toHaveSize(0);
    expect(fixture.nativeElement.textContent).not.toContain('Ayesha Khan');
  });

  it('keeps employees eligible when the matching overtime record is unposted', () => {
    overtimeListService.fetchOvertimeList.and.returnValue(of([
      {
        id: 'overtime-unposted',
        values: {
          employee_code: 'EMP-001',
          overtime_date: `${fixture.componentInstance.selectedMonth()}-01`,
          flag: '0',
        },
      },
    ]));

    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.employees()[0].flag).toBe('0');
    expect(fixture.componentInstance.filteredEmployees().map((employee) => employee.EmployeeCode))
      .toContain('EMP-001');
    expect(fixture.nativeElement.textContent).toContain('Ayesha Khan');
  });

  it('keeps employees eligible when their overtime was posted in a different month', () => {
    overtimeListService.fetchOvertimeList.and.returnValue(of([
      {
        id: 'overtime-previous-month',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-09-30',
          status: 'Pending',
        },
      },
    ]));

    fixture.componentInstance.onMonthChange('2026-10');
    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.employees()[0].flag).toBe('0');
    expect(fixture.componentInstance.filteredEmployees().map((employee) => employee.EmployeeCode))
      .toContain('EMP-001');
    expect(fixture.nativeElement.textContent).toContain('Ayesha Khan');
  });

  it('does not hide an employee for an overtime record without a date', () => {
    overtimeListService.fetchOvertimeList.and.returnValue(of([
      { id: 'overtime-without-date', values: { employee_code: 'EMP-001', status: 'Pending' } },
    ]));

    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    expect(fixture.componentInstance.filteredEmployees().map((employee) => employee.EmployeeCode))
      .toContain('EMP-001');
  });

  it('updates posted eligibility when the selected month changes', () => {
    overtimeListService.fetchOvertimeList.and.returnValue(of([
      {
        id: 'overtime-october',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          status: 'Pending',
        },
      },
    ]));

    fixture.componentInstance.onMonthChange('2026-10');
    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredEmployees()).toHaveSize(0);

    fixture.componentInstance.onMonthChange('2026-11');
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredEmployees().map((employee) => employee.EmployeeCode))
      .toContain('EMP-001');
  });

  it('keeps a failed employee unposted and selected for retry', () => {
    overtimeListService.postOvertimeEmployee.and.returnValue(throwError(() => new Error('Network error')));
    const checkbox = fixture.nativeElement.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));

    fixture.componentInstance.postSelectedEmployees();
    fixture.detectChanges();

    expect(fixture.componentInstance.employees()[0].flag).toBe('0');
    expect(fixture.componentInstance.employees()[0].overtimeStatus).toBe('Not Posted');
    expect(fixture.componentInstance.selectedEmployeeKeys().has('EMP-001')).toBe(true);
  });

  it('filters the eligible employees by search text', () => {
    fixture.componentInstance.onSearchChange('finance');

    expect(fixture.componentInstance.filteredEmployees().length).toBe(1);
    fixture.componentInstance.onSearchChange('missing');
    expect(fixture.componentInstance.filteredEmployees().length).toBe(0);
  });

  it('returns to the overtime list', () => {
    fixture.componentInstance.goToList();

    expect(router.navigate).toHaveBeenCalledWith(['/setup/overtime-list']);
  });
});
