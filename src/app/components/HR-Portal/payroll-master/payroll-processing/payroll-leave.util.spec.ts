import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  computePayrollLeaveDeduction,
  countPayrollLeaveDays,
  payrollLeaveSearchEmployeeCode,
} from './payroll-leave.util';

describe('payrollLeaveSearchEmployeeCode', () => {
  it('formats employee codes for the leave search API without changing the Emp prefix casing', () => {
    expect(payrollLeaveSearchEmployeeCode('EMP-00000033')).toBe('Emp-00000033');
    expect(payrollLeaveSearchEmployeeCode('Emp-00000115')).toBe('Emp-00000115');
    expect(payrollLeaveSearchEmployeeCode('00000055')).toBe('Emp-00000055');
  });
});

describe('computePayrollLeaveDeduction', () => {
  it('calculates the deduction using the selected month day count', () => {
    expect(computePayrollLeaveDeduction(62000, 2, 2026, 10)).toBe(4000);
  });

  it('uses the leap-year day count for February', () => {
    expect(computePayrollLeaveDeduction(29000, 1, 2024, 2)).toBe(1000);
  });

  it('returns zero for an invalid month', () => {
    expect(computePayrollLeaveDeduction(62000, 2, 2026, 13)).toBe(0);
  });
});

describe('countPayrollLeaveDays', () => {
  it('counts unique paid and unpaid leave days overlapping the payroll month', () => {
    const result = countPayrollLeaveDays(
      [
        {
          EmployeeId: 'Emp-00000011',
          FromDate: '2026-09-29',
          ToDate: '2026-10-02',
          LeaveType: 'Annual',
        },
        {
          EmployeeId: 'emp-00000011',
          FromDate: '2026-10-02',
          ToDate: '2026-10-03',
          LeaveType: 'Unannounced Leave',
        },
        {
          EmployeeId: 'Emp-00000011',
          FromDate: '2026-10-03',
          ToDate: '2026-10-04',
          LeaveType: 'Sick',
        },
        {
          EmployeeId: 'Emp-00000012',
          FromDate: '2026-11-01',
          ToDate: '2026-11-03',
          LeaveType: 'Annual',
        },
      ],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 2, unpaid: 2 });
    expect(result.has('00000012')).toBe(false);
  });

  it('accepts slash-formatted dates and returns no counts for invalid payroll months', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000011',
        FromDate: '31/10/2026',
        ToDate: '01/11/2026',
        LeaveType: 'Annual',
      }],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 1, unpaid: 0 });
    expect(countPayrollLeaveDays([], '2026-13', new Map())).toEqual(new Map());
  });

  it('counts leave request dates even when attendance has no matching absence slots', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000011',
        FromDate: '2026-10-01',
        ToDate: '2026-10-03',
        LeaveType: 'Annual',
      }],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 3, unpaid: 0 });
  });

  it('counts type 02 as unpaid leave', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000011',
        FromDate: '2026-10-10',
        ToDate: '2026-10-12',
        LeaveType: '02',
      }],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 0, unpaid: 3 });
  });

  it('uses the leave type code 02 to count the request as unpaid', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000011',
        FromDate: '2026-10-10',
        ToDate: '2026-10-12',
        LeaveType: 'Unannounced Leave',
        LeaveTypeCode: '02',
      }],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 0, unpaid: 3 });
  });

  it('counts Unannounced Leave as unpaid when the API includes a different type field', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000055',
        FromDate: '2026-11-03',
        ToDate: '2026-11-03',
        LeaveType: 'Unannounced Leave',
        LeaveTypeCode: 'Leave',
      }],
      '2026-11',
    );

    expect(result.get('00000055')).toEqual({ paid: 0, unpaid: 1 });
  });

  it('counts the employee leave-list response dates within the selected payroll month', () => {
    const result = countPayrollLeaveDays(
      [
        ['2026-11-27 00:00:00', '2026-11-28 00:00:00'],
        ['2026-11-30 00:00:00', '2026-11-30 00:00:00'],
        ['2026-11-16 00:00:00', '2026-11-16 00:00:00'],
        ['2026-11-20 00:00:00', '2026-11-21 00:00:00'],
        ['2026-11-03 00:00:00', '2026-11-04 00:00:00'],
        ['2026-11-07 00:00:00', '2026-11-07 00:00:00'],
        ['2026-11-14 00:00:00', '2026-11-14 00:00:00'],
      ].map(([fromDate, toDate]) => ({
        EmployeeId: 'Emp-00000055',
        FromDate: fromDate,
        ToDate: toDate,
        LeaveType: 'Unannounced Leave',
        LeaveTypeCode: '02',
      })),
      '2026-11',
    );

    expect(result.get('00000055')).toEqual({ paid: 0, unpaid: 10 });
  });

  it('counts OD, LWP, and 01 Test as unpaid whenever their leave type code is 02', () => {
    const result = countPayrollLeaveDays(
      [
        {
          EmployeeId: 'Emp-00000011',
          FromDate: '2026-10-01',
          ToDate: '2026-10-01',
          LeaveType: 'OD',
          LeaveTypeCode: '02',
        },
        {
          EmployeeId: 'Emp-00000011',
          FromDate: '2026-10-02',
          ToDate: '2026-10-02',
          LeaveType: 'LWP',
          LeaveTypeCode: '02',
        },
        {
          EmployeeId: 'Emp-00000011',
          FromDate: '2026-10-03',
          ToDate: '2026-10-03',
          LeaveType: '01 Test',
          LeaveTypeCode: '02',
        },
      ],
      '2026-10',
    );

    expect(result.get('00000011')).toEqual({ paid: 0, unpaid: 3 });
  });

  it('counts the leave application shown in the September payroll period', () => {
    const result = countPayrollLeaveDays(
      [{
        EmployeeId: 'Emp-00000033',
        FromDate: '29/09/2026',
        ToDate: '30/09/2026',
        LeaveType: 'Causal',
      }],
      '2026-09',
    );

    expect(result.get('00000033')).toEqual({ paid: 2, unpaid: 0 });
  });
});
