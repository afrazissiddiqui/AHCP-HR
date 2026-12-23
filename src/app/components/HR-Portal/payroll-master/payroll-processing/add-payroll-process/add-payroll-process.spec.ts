import { describe, expect, it } from 'vitest';
import {
  computeBasicSalary,
  computeEobiContributions,
  computeEobiEmployeeContribution,
  computeEobiEmployerContribution,
  computeGratuity,
  computeGrossSalaryPayable,
  computeGrossSalaryPayables,
  computeGrossSalaryBreakdown,
  computeMedicalAllowance,
  computeNetPayable,
  computeOvertimeAmount,
  computeOvertimeRate,
  DEFAULT_MINIMUM_WAGE,
} from '../../payroll-setup/payroll-setup.service';
import {
  latestSubmittedCumulativeOvertimeHours,
  sumSubmittedTotalDownTimeAmount,
  latestSubmittedTotalOvertimeAmount,
} from '../payroll-overtime.util';
import { isPayrollDraftSnapshot } from './payroll-draft';

describe('isPayrollDraftSnapshot', () => {
  const validDraft = {
    remarks: 'October payroll',
    fuelPriceAdjust: 0,
    minimumWageAdjust: 37000,
    selectedMonth: 10,
    selectedYear: 2026,
    selectedBranch: '',
    searchText: '',
    allApprovalsSelected: false,
    approvalOverrides: [{ employeeId: 'employee-1', approved: true }],
    rowEdits: [{ employeeId: 'employee-1', values: { bonus: 1200, arrears: 300 } }],
  };

  it('accepts a whitelisted payroll input snapshot', () => {
    expect(isPayrollDraftSnapshot(validDraft)).toBe(true);
  });

  it('rejects employee records, catalog data, and unsupported row fields', () => {
    expect(isPayrollDraftSnapshot({ ...validDraft, employeeSummaries: [{ EmployeeName: 'Sensitive' }] }))
      .toBe(false);
    expect(
      isPayrollDraftSnapshot({
        ...validDraft,
        rowEdits: [
          { employeeId: 'employee-1', values: { bonus: 1200 }, employeeName: 'Sensitive' },
        ],
      }),
    ).toBe(false);
    expect(
      isPayrollDraftSnapshot({
        ...validDraft,
        rowEdits: [{ employeeId: 'employee-1', values: { unknownField: 1 } }],
      }),
    ).toBe(false);
  });
});

describe('computeOvertimeRate', () => {
  it('calculates the hourly rate by dividing gross salary by 26 days and 8 hours', () => {
    expect(computeOvertimeRate(30000)).toBe(144.23);
  });

  it('returns zero for non-positive gross salary', () => {
    expect(computeOvertimeRate(0)).toBe(0);
    expect(computeOvertimeRate(-30000)).toBe(0);
  });

  it('calculates overtime pay from the hourly rate and overtime hours', () => {
    expect(computeOvertimeAmount(computeOvertimeRate(30000), 5)).toBe(721.15);
  });
});

describe('EOBI contributions', () => {
  it('calculates employee and employer contributions from the configured minimum wage', () => {
    expect(computeEobiEmployeeContribution(DEFAULT_MINIMUM_WAGE)).toBe(370);
    expect(computeEobiEmployerContribution(DEFAULT_MINIMUM_WAGE)).toBe(1850);
    expect(computeEobiContributions(DEFAULT_MINIMUM_WAGE, true)).toEqual({
      employee: 370,
      employer: 1850,
    });
  });

  it('returns zero contributions when EOBI is not applicable', () => {
    expect(computeEobiContributions(DEFAULT_MINIMUM_WAGE, false)).toEqual({
      employee: 0,
      employer: 0,
    });
  });
});

describe('latestSubmittedCumulativeOvertimeHours', () => {
  it('uses the latest submitted monthly snapshot for the selected employee', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          cumulative_ot_hours: 50.03,
          updated_at: '2026-10-31T12:00:00Z',
          flag: '1',
        },
      },
      {
        id: '2',
        values: {
          employeeCode: 'emp-001',
          overtimeDate: '2026-10-01',
          cumulativeOtHours: '84.05',
          updatedAt: '2026-11-01T12:00:00Z',
          flag: 1,
        },
      },
      {
        id: '3',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-09-30',
          cumulative_ot_hours: 8,
          flag: '1',
        },
      },
      {
        id: '4',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-20',
          cumulative_ot_hours: 4,
          flag: '0',
        },
      },
      {
        id: '5',
        values: {
          employee_code: 'EMP-002',
          overtime_date: '2026-10-20',
          cumulative_ot_hours: 7,
          flag: '1',
        },
      },
    ];

    expect(latestSubmittedCumulativeOvertimeHours(records, ['EMP-001'], '2026-10')).toBe(84.05);
  });

  it('uses the larger numeric record ID when snapshot timestamps are unavailable', () => {
    const records = [
      {
        id: '12',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          cumulative_ot_hours: 84.05,
          flag: '1',
        },
      },
      {
        id: '9',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          cumulative_ot_hours: 50.03,
          flag: '1',
        },
      },
    ];

    expect(latestSubmittedCumulativeOvertimeHours(records, ['EMP-001'], '2026-10')).toBe(84.05);
  });

  it('uses cumulative_ot_hours from submitted overtime records', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          cumulative_ot_hours: '117.52',
          cpl_hours_to_cash: '13.52',
          overtime_hours: 99,
          flag: '1',
        },
      },
    ];

    expect(latestSubmittedCumulativeOvertimeHours(records, ['EMP-001'], '2026-10')).toBe(117.52);
  });

  it('includes approved overtime records when the API omits the flag field', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'Emp-00000004',
          overtime_date: '2026-10-01',
          status: 'Approved',
          cumulative_ot_hours: '117.52',
        },
      },
    ];

    expect(
      latestSubmittedCumulativeOvertimeHours(records, ['EMP-00000004'], '2026-10'),
    ).toBe(117.52);
  });

  it('matches payroll numeric employee codes to overtime Emp-prefixed codes', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'Emp-00000004',
          overtime_date: '2026-10-01',
          status: 'Approved',
          cumulative_ot_hours: '117.52',
        },
      },
    ];

    expect(
      latestSubmittedCumulativeOvertimeHours(records, ['00000004'], '2026-10'),
    ).toBe(117.52);
  });
});

describe('latestSubmittedTotalOvertimeAmount', () => {
  it('uses the latest submitted monthly overtime amount for the selected employee', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          total_overtime_amount: '1250.25',
          updated_at: '2026-10-31T12:00:00Z',
          flag: '1',
        },
      },
      {
        id: '2',
        values: {
          employeeCode: 'emp-001',
          overtimeDate: '2026-10-01',
          totalOvertimeAmount: 750.5,
          updatedAt: '2026-11-01T12:00:00Z',
          flag: 1,
        },
      },
      {
        id: '3',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-09-30',
          total_overtime_amount: 500,
          flag: '1',
        },
      },
      {
        id: '4',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-20',
          total_overtime_amount: 900,
          flag: '0',
        },
      },
      {
        id: '5',
        values: {
          employee_code: 'EMP-002',
          overtime_date: '2026-10-20',
          total_overtime_amount: 300,
          flag: '1',
        },
      },
    ];

    expect(latestSubmittedTotalOvertimeAmount(records, ['EMP-001'], '2026-10')).toBe(750.5);
  });

  it('matches payroll numeric employee codes to overtime Emp-prefixed codes', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'Emp-00000004',
          overtime_date: '2026-10-01',
          total_overtime_amount: '117.52',
          status: 'Approved',
        },
      },
    ];

    expect(
      latestSubmittedTotalOvertimeAmount(records, ['00000004'], '2026-10'),
    ).toBe(117.52);
  });
});

describe('sumSubmittedTotalDownTimeAmount', () => {
  it('sums only selected-employee downtime amounts from submitted records in the payroll month', () => {
    const records = [
      {
        id: '1',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-01',
          total_down_time_hours: 2.5,
          total_down_time_amount: 125.75,
          flag: '1',
        },
      },
      {
        id: '2',
        values: {
          employeeCode: 'emp-001',
          overtimeDate: '2026-10-15',
          totalDownTimeHours: '1.25',
          totalDownTimeAmount: '80.50',
          flag: 1,
        },
      },
      {
        id: '3',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-09-30',
          total_down_time_hours: 8,
          total_down_time_amount: 999,
          flag: '1',
        },
      },
      {
        id: '4',
        values: {
          employee_code: 'EMP-001',
          overtime_date: '2026-10-20',
          total_down_time_hours: 4,
          total_down_time_amount: 999,
          flag: '0',
        },
      },
      {
        id: '5',
        values: {
          employee_code: 'EMP-002',
          overtime_date: '2026-10-20',
          total_down_time_hours: 7,
          total_down_time_amount: 999,
          flag: '1',
        },
      },
    ];

    expect(sumSubmittedTotalDownTimeAmount(records, ['EMP-001'], '2026-10')).toBe(206.25);
  });
});

describe('computeGrossSalaryBreakdown', () => {
  it('splits hybrid salary between cash and bank based on percentages', () => {
    const result = computeGrossSalaryBreakdown(100000, 'Hybrid', 40, 60);

    expect(result.grossSalaryInCash).toBe(40000);
    expect(result.grossSalaryInBank).toBe(60000);
  });

  it('treats cash-only and bank-only payroll as full allocation to one side', () => {
    expect(computeGrossSalaryBreakdown(100000, 'Cash', '', '')).toEqual({
      grossSalaryInCash: 100000,
      grossSalaryInBank: 0,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Bank', '', '')).toEqual({
      grossSalaryInCash: 0,
      grossSalaryInBank: 100000,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Bank Salary', '', '')).toEqual({
      grossSalaryInCash: 0,
      grossSalaryInBank: 100000,
    });

    expect(computeGrossSalaryBreakdown(100000, 'Cash Salary', '', '')).toEqual({
      grossSalaryInCash: 100000,
      grossSalaryInBank: 0,
    });
  });

  it('derives basic salary as gross salary in bank divided by 110 times 100', () => {
    const bankGross = computeGrossSalaryBreakdown(15000, 'Bank', '', '').grossSalaryInBank;
    expect(computeBasicSalary(bankGross)).toBeCloseTo((bankGross / 110) * 100, 2);
  });

  it('derives medical allowance as gross salary in bank divided by 110 times 10', () => {
    const bankGross = computeGrossSalaryBreakdown(15000, 'Bank', '', '').grossSalaryInBank;
    const medicalAllowance = computeMedicalAllowance(bankGross);

    expect(medicalAllowance).toBeCloseTo(1363.64, 2);
  });

  it('uses bank gross rather than total hybrid gross for medical allowance', () => {
    const breakdown = computeGrossSalaryBreakdown(1092000, 'Hybrid', 50, 50);

    expect(breakdown.grossSalaryInBank).toBe(546000);
    expect(computeMedicalAllowance(breakdown.grossSalaryInBank)).toBeCloseTo(49636.36, 2);
    expect(computeMedicalAllowance(1092000)).toBeCloseTo(99272.73, 2);
  });

  it('uses the bank gross for basic salary regardless of the payment mode', () => {
    for (const [mode, cashPercentage, bankPercentage] of [
      ['Bank', '', ''],
      ['Cash', '', ''],
      ['Hybrid', 40, 60],
    ] as const) {
      const breakdown = computeGrossSalaryBreakdown(
        100000,
        mode,
        cashPercentage,
        bankPercentage,
      );

      expect(computeBasicSalary(breakdown.grossSalaryInBank)).toBeCloseTo(
        (breakdown.grossSalaryInBank / 110) * 100,
        2,
      );
    }
  });

  it('uses bank gross as the gratuity calculation base', () => {
    const breakdown = computeGrossSalaryBreakdown(1092000, 'Hybrid', 50, 50);
    const asOf = new Date('2025-01-01T00:00:00');

    expect(computeGratuity(breakdown.grossSalaryInBank, '2024-01-01', asOf)).toBeCloseTo(45500, 2);
    expect(computeGratuity(1092000, '2024-01-01', asOf)).toBeCloseTo(91000, 2);
  });
});

describe('computeNetPayable', () => {
  it('calculates gross payable without medical allowance in earnings', () => {
    expect(
      computeNetPayable({
        basicSalary: 100000,
        medicalAllowance: 10000,
        fuelAllowance: 5000,
        mobileAllowance: 2000,
        carAllowance: 3000,
        otherAllowances: 1000,
        bonus: 4000,
        overtime: 6000,
        providentFund: 8000,
        eobi: 1000,
        arrears: 7000,
        gratuity: 2500,
        loanInstallment: 3000,
        otherDeductions: 1500,
      }),
    ).toBe(117000);
  });
});

describe('computeGrossSalaryPayable', () => {
  it('adds the requested earnings and deducts employee contributions and adjustments', () => {
    expect(
      computeGrossSalaryPayable({
        grossSalaryInBank: 100000,
        fuelAllowance: 5000,
        mobileAllowance: 2000,
        carAllowance: 3000,
        otherAllowances: 1000,
        bonus: 4000,
        overtime: 6000,
        arrears: 7000,
        providentFund: 8000,
        eobiEmployee: 1000,
        loanDeduction: 3000,
        advanceDeduction: 1500,
        lateAttendanceDeduction: 500,
        downTime: 2500,
      }),
    ).toBe(111500);
  });

  it('rounds to two decimals and does not return a negative payable', () => {
    const amounts = {
      grossSalaryInBank: 100.127,
      fuelAllowance: 0,
      mobileAllowance: 0,
      carAllowance: 0,
      otherAllowances: 0,
      bonus: 0,
      overtime: 0,
      arrears: 0,
      providentFund: 0,
      eobiEmployee: 0,
      loanDeduction: 0,
      advanceDeduction: 0,
      lateAttendanceDeduction: 0,
      downTime: 0,
    };
    expect(computeGrossSalaryPayable(amounts)).toBe(100.13);
    expect(computeGrossSalaryPayable({ ...amounts, providentFund: 200 })).toBe(0);
  });
});

describe('computeGrossSalaryPayables', () => {
  const adjustments = {
    fuelAllowance: 5000,
    mobileAllowance: 2000,
    carAllowance: 3000,
    otherAllowances: 1000,
    bonus: 4000,
    overtime: 6000,
    arrears: 7000,
    providentFund: 8000,
    eobiEmployee: 1000,
    loanDeduction: 3000,
    advanceDeduction: 1500,
    lateAttendanceDeduction: 500,
    downTime: 2000,
  };

  it('calculates only bank payable when the employee has both bank and cash salary', () => {
    expect(
      computeGrossSalaryPayables({
        ...adjustments,
        grossSalaryInBank: 100000,
        grossSalaryInCash: 50000,
      }),
    ).toEqual({ grossPayableBank: 112000, grossPayableCash: 0 });
  });

  it('sets hybrid cash payable to gross salary in cash', () => {
    expect(
      computeGrossSalaryPayables({
        ...adjustments,
        grossSalaryInBank: 100000,
        grossSalaryInCash: 50000,
        paymentMode: 'Hybrid',
      }),
    ).toEqual({ grossPayableBank: 112000, grossPayableCash: 50000 });
  });

  it('calculates only cash payable when the employee has cash salary and no bank salary', () => {
    expect(
      computeGrossSalaryPayables({
        ...adjustments,
        grossSalaryInBank: 0,
        grossSalaryInCash: 100000,
      }),
    ).toEqual({ grossPayableBank: 0, grossPayableCash: 112000 });
  });

  it('calculates only bank payable when the employee has bank salary and no cash salary', () => {
    expect(
      computeGrossSalaryPayables({
        ...adjustments,
        grossSalaryInBank: 100000,
        grossSalaryInCash: 0,
      }),
    ).toEqual({ grossPayableBank: 112000, grossPayableCash: 0 });
  });
});
