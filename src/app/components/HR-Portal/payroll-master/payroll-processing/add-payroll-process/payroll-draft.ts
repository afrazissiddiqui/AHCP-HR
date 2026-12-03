import { GL_ACCOUNT_BRANCH_OPTIONS } from '../../../../setup/gl-account-determination/gl-account-branch.options';

export const PAYROLL_EDITABLE_FIELDS = [
  'mobileAllowance',
  'carAllowance',
  'otherAllowances',
  'bonus',
  'overtimeHours',
  'arrears',
  'loanAdjustment',
  'loanAdvForm',
] as const;

export type PayrollEditableField = (typeof PAYROLL_EDITABLE_FIELDS)[number];

export interface PayrollDraftRowEdit {
  employeeId: string;
  values: Partial<Record<PayrollEditableField, number>>;
}

interface PayrollDraftApproval {
  employeeId: string;
  approved: boolean;
}

export interface PayrollDraftSnapshot {
  remarks: string;
  fuelPriceAdjust: number;
  minimumWageAdjust: number;
  selectedMonth: number;
  selectedYear: number;
  selectedBranch: string;
  searchText: string;
  allApprovalsSelected: boolean;
  approvalOverrides: PayrollDraftApproval[];
  rowEdits: PayrollDraftRowEdit[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isValidPayrollAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e12;
}

export function isPayrollDraftSnapshot(value: unknown): value is PayrollDraftSnapshot {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      'remarks',
      'fuelPriceAdjust',
      'minimumWageAdjust',
      'selectedMonth',
      'selectedYear',
      'selectedBranch',
      'searchText',
      'allApprovalsSelected',
      'approvalOverrides',
      'rowEdits',
    ])
  ) {
    return false;
  }

  if (
    typeof value['remarks'] !== 'string' ||
    value['remarks'].length > 2000 ||
    !isValidPayrollAmount(value['fuelPriceAdjust']) ||
    !isValidPayrollAmount(value['minimumWageAdjust']) ||
    !Number.isInteger(value['selectedMonth']) ||
    Number(value['selectedMonth']) < 1 ||
    Number(value['selectedMonth']) > 12 ||
    !Number.isInteger(value['selectedYear']) ||
    Number(value['selectedYear']) < 1900 ||
    Number(value['selectedYear']) > 9999 ||
    typeof value['selectedBranch'] !== 'string' ||
    value['selectedBranch'].length > 100 ||
    (value['selectedBranch'] !== '' &&
      !GL_ACCOUNT_BRANCH_OPTIONS.some((branch) => branch.code === value['selectedBranch'])) ||
    typeof value['searchText'] !== 'string' ||
    value['searchText'].length > 200 ||
    typeof value['allApprovalsSelected'] !== 'boolean' ||
    !Array.isArray(value['approvalOverrides']) ||
    value['approvalOverrides'].length > 5000 ||
    !Array.isArray(value['rowEdits']) ||
    value['rowEdits'].length > 5000
  ) {
    return false;
  }

  const approvalIds = new Set<string>();
  for (const approval of value['approvalOverrides']) {
    if (
      !isRecord(approval) ||
      !hasOnlyKeys(approval, ['employeeId', 'approved']) ||
      typeof approval['employeeId'] !== 'string' ||
      !approval['employeeId'].trim() ||
      approval['employeeId'].length > 128 ||
      approvalIds.has(approval['employeeId']) ||
      typeof approval['approved'] !== 'boolean'
    ) {
      return false;
    }
    approvalIds.add(approval['employeeId']);
  }

  const rowIds = new Set<string>();
  for (const edit of value['rowEdits']) {
    if (
      !isRecord(edit) ||
      !hasOnlyKeys(edit, ['employeeId', 'values']) ||
      typeof edit['employeeId'] !== 'string' ||
      !edit['employeeId'].trim() ||
      edit['employeeId'].length > 128 ||
      rowIds.has(edit['employeeId'])
    ) {
      return false;
    }

    const values = edit['values'];
    if (!isRecord(values)) {
      return false;
    }

    const fields = Object.keys(values);
    if (
      fields.length === 0 ||
      !hasOnlyKeys(values, PAYROLL_EDITABLE_FIELDS) ||
      fields.some((field) => !isValidPayrollAmount(values[field]))
    ) {
      return false;
    }
    rowIds.add(edit['employeeId']);
  }

  return true;
}
