import type { OvertimeListRecord } from '../../../../services/overtime-list.service';

export function sumSubmittedCumulativeOvertimeHours(
  records: OvertimeListRecord[],
  employeeKeys: string[],
  payrollMonth: string,
): number {
  const normalizedEmployeeKeys = new Set(
    employeeKeys.map(normalizeEmployeeKey).filter(Boolean),
  );

  return records.reduce((total, record) => {
    const values = record.values;
    const flag = getValue(values, ['flag']);
    if (!isSubmitted(flag)) {
      return total;
    }

    const matchesEmployee = getValues(values, ['employeeCode', 'employeeId']).some(
      (employeeKey) => normalizedEmployeeKeys.has(normalizeEmployeeKey(employeeKey)),
    );
    if (!matchesEmployee) {
      return total;
    }

    const overtimeDate = getValue(values, ['overtimeDate', 'otDate', 'date']);
    if (getPayrollMonth(overtimeDate) !== payrollMonth) {
      return total;
    }

    const cumulativeOvertimeHours = Number(getValue(values, ['cumulativeOtHours']) ?? 0);
    return total + (
      Number.isFinite(cumulativeOvertimeHours) && cumulativeOvertimeHours > 0
        ? cumulativeOvertimeHours
        : 0
    );
  }, 0);
}

export function sumSubmittedTotalDownTimeAmount(
  records: OvertimeListRecord[],
  employeeKeys: string[],
  payrollMonth: string,
): number {
  const normalizedEmployeeKeys = new Set(
    employeeKeys.map(normalizeEmployeeKey).filter(Boolean),
  );

  return records.reduce((total, record) => {
    const values = record.values;
    if (!isSubmitted(getValue(values, ['flag']))) {
      return total;
    }

    const matchesEmployee = getValues(values, ['employeeCode', 'employeeId']).some(
      (employeeKey) => normalizedEmployeeKeys.has(normalizeEmployeeKey(employeeKey)),
    );
    if (!matchesEmployee) {
      return total;
    }

    const overtimeDate = getValue(values, ['overtimeDate', 'otDate', 'date']);
    if (getPayrollMonth(overtimeDate) !== payrollMonth) {
      return total;
    }

    const downTimeAmount = Number(getValue(values, ['totalDownTimeAmount']));
    return total + (
      Number.isFinite(downTimeAmount) && downTimeAmount > 0
        ? downTimeAmount
        : 0
    );
  }, 0);
}

export function sumSubmittedTotalOvertimeAmount(
  records: OvertimeListRecord[],
  employeeKeys: string[],
  payrollMonth: string,
): number {
  const normalizedEmployeeKeys = new Set(
    employeeKeys.map(normalizeEmployeeKey).filter(Boolean),
  );

  const total = records.reduce((sum, record) => {
    const values = record.values;
    if (!isSubmitted(getValue(values, ['flag']))) {
      return sum;
    }

    const matchesEmployee = getValues(values, ['employeeCode', 'employeeId']).some(
      (employeeKey) => normalizedEmployeeKeys.has(normalizeEmployeeKey(employeeKey)),
    );
    if (!matchesEmployee) {
      return sum;
    }

    const overtimeDate = getValue(values, ['overtimeDate', 'otDate', 'date']);
    if (getPayrollMonth(overtimeDate) !== payrollMonth) {
      return sum;
    }

    const amount = Number(getValue(values, ['totalOvertimeAmount']));
    return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
  }, 0);

  return Math.round((total + Number.EPSILON) * 100) / 100;
}

function getValue(record: Record<string, unknown>, keys: string[]): unknown {
  return getValues(record, keys)[0];
}

function getValues(record: Record<string, unknown>, keys: string[]): unknown[] {
  const normalizedKeys = new Set(keys.map(normalizeKey));
  return Object.entries(record)
    .filter(
      ([key, value]) =>
        normalizedKeys.has(normalizeKey(key)) &&
        value !== undefined &&
        value !== null &&
        String(value).trim() !== '',
    )
    .map(([, value]) => value);
}

function normalizeKey(value: unknown): string {
  return String(value ?? '').toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeEmployeeKey(value: unknown): string {
  const employeeKey = String(value ?? '').trim();
  const empCode = employeeKey.match(/^emp-(\d+)$/i);
  if (empCode) {
    return empCode[1].padStart(8, '0');
  }
  if (/^\d+$/.test(employeeKey)) {
    return employeeKey.padStart(8, '0');
  }
  return normalizeKey(employeeKey);
}

function isSubmitted(value: unknown): boolean {
  return value !== false &&
    !['0', 'false', 'no'].includes(String(value ?? '').trim().toLocaleLowerCase());
}

function getPayrollMonth(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
  }
  if (typeof value !== 'string') {
    return '';
  }
  const match = value.trim().match(/^(\d{4})-(\d{1,2})/);
  return match ? `${match[1]}-${match[2].padStart(2, '0')}` : '';
}
