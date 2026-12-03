import { describe, expect, it } from 'vitest';
import { LeaveApplicationRecord } from '../services/leave-application.service';
import {
  exceedsCplMonthlyLeaveDayLimit,
  getCplMonthlyQueryRange,
  isCplDailyAdjustmentLeaveType,
  isCplLeaveType,
  isCplMonthlyLimitLeaveType,
} from './cpl-leave-limit.util';

function application(overrides: Partial<LeaveApplicationRecord> = {}): LeaveApplicationRecord {
  return {
    Id: 1,
    FormNumber: 'LR-1',
    EmployeeId: 'EMP-1',
    EmployeeName: 'Employee One',
    Department: '',
    EmployeeCategory: '',
    EmploymentNature: '',
    EmploymentType: '',
    WorkGradeLevel: '',
    JobTitle: '',
    Location: '',
    RequestDate: '',
    LeaveType: 'CPL',
    LeaveTypeCode: '',
    CauseOfLeave: '',
    FromDate: '2026-05-01',
    ToDate: '2026-05-02',
    TotalLeaveDaysRequested: '2',
    RequestStatus: 'Submitted',
    Remarks: '',
    TotalLeaves: '0',
    LeavesAvailed: '0',
    RemainingLeaves: '0',
    HeaderInfo: {
      type: '',
      formNumber: '',
      employeeId: '',
      employeeName: '',
      employeeCategory: '',
      employmentNature: '',
      employmentType: '',
      workGradeLevel: '',
      department: '',
      jobTitle: '',
      location: '',
    },
    LeaveRequest: {
      requestDate: '',
      leaveType: 'CPL',
      causeOfLeave: '',
      fromDate: '',
      toDate: '',
      totalLeaveDaysRequested: 2,
      requestStatus: 'Submitted',
      remarks: '',
    },
    LeaveBalanceInformation: { totalLeaves: 0, leavesAvailed: 0, remainingLeaves: 0 },
    ...overrides,
  };
}

describe('CPL monthly leave limit', () => {
  it('allows exactly four days and blocks a fifth day in the same month', () => {
    const existing = [application({ ToDate: '2026-05-03', TotalLeaveDaysRequested: '3' })];

    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-04', '2026-05-04')).toBe(false);
    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-04', '2026-05-05')).toBe(true);
  });

  it('counts days per calendar month and scopes prior requests to the employee', () => {
    const existing = [
      application({ ToDate: '2026-05-03' }),
      application({ Id: 2, EmployeeId: 'EMP-2', ToDate: '2026-05-04' }),
    ];

    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-04', '2026-05-04')).toBe(false);
    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-31', '2026-06-01')).toBe(false);
  });

  it('does not count rejected or currently edited requests', () => {
    const existing = [
      application({ ToDate: '2026-05-04', RequestStatus: 'Rejected' }),
      application({ Id: 9, ToDate: '2026-05-04' }),
    ];

    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-05', '2026-05-05', '9')).toBe(false);
  });

  it('recognizes CPL leave types and queries the full calendar months touched', () => {
    expect(isCplLeaveType('Compensatory Leave (CPL)')).toBe(true);
    expect(isCplLeaveType('CPL ( Daily Adjustment)')).toBe(false);
    expect(isCplDailyAdjustmentLeaveType('CPL ( Daily Adjustment)')).toBe(true);
    expect(isCplMonthlyLimitLeaveType('CPL')).toBe(true);
    expect(isCplMonthlyLimitLeaveType('CPL ( Daily Adjustment)')).toBe(true);
    expect(isCplLeaveType('Annual Leave')).toBe(false);
    expect(getCplMonthlyQueryRange('2026-05-18', '2026-06-03')).toEqual({
      fromDate: '2026-05-01',
      toDate: '2026-06-30',
    });
  });

  it('counts CPL and Daily Adjustment days together against the monthly cap', () => {
    const existing = [
      application({ LeaveType: 'CPL', ToDate: '2026-05-01' }),
      application({
        Id: 2,
        LeaveType: 'CPL ( Daily Adjustment)',
        LeaveTypeCode: 'CPL-DA',
        FromDate: '2026-05-03',
        ToDate: '2026-05-04',
      }),
    ];

    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-05', '2026-05-05')).toBe(false);
    expect(exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-05', '2026-05-06')).toBe(true);
  });

  it('applies the same monthly cap when the request uses Daily Adjustment', () => {
    const existing = [
      application({
        LeaveType: 'CPL',
        FromDate: '2026-05-01',
        ToDate: '2026-05-04',
      }),
    ];

    expect(
      exceedsCplMonthlyLeaveDayLimit(existing, 'EMP-1', '2026-05-05', '2026-05-05'),
    ).toBe(true);
  });
});
