import type { OvertimeListRecord } from '../../../../services/overtime-list.service';

export function latestSubmittedCumulativeOvertimeHours(
  records: OvertimeListRecord[],
  employeeKeys: string[],
  payrollMonth: string,
): number {
  const normalizedEmployeeKeys = new Set(
    employeeKeys.map(normalizeEmployeeKey).filter(Boolean),
  );

  let latestSnapshot: {
    hours: number;
    updatedAt: number | null;
    recordId: number | null;
    index: number;
  } | null = null;

  for (const [index, record] of records.entries()) {
    const values = record.values;
    const flag = getValue(values, ['flag']);
    if (!isSubmitted(flag)) {
      continue;
    }

    const matchesEmployee = getValues(values, ['employeeCode', 'employeeId']).some(
      (employeeKey) => normalizedEmployeeKeys.has(normalizeEmployeeKey(employeeKey)),
    );
    if (!matchesEmployee) {
      continue;
    }

    const overtimeDate = getValue(values, ['overtimeDate', 'otDate', 'date']);
    if (getPayrollMonth(overtimeDate) !== payrollMonth) {
      continue;
    }

    const cumulativeOvertimeHours = Number(getValue(values, ['cumulativeOtHours']) ?? 0);
    if (!Number.isFinite(cumulativeOvertimeHours) || cumulativeOvertimeHours < 0) {
      continue;
    }

    const snapshot = {
      hours: cumulativeOvertimeHours,
      updatedAt: getRecordTimestamp(values),
      recordId: getNumericRecordId(record.id),
      index,
    };
    if (!latestSnapshot || isLaterSnapshot(snapshot, latestSnapshot)) {
      latestSnapshot = snapshot;
    }
  }

  return latestSnapshot?.hours ?? 0;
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

function getRecordTimestamp(values: Record<string, unknown>): number | null {
  for (const key of ['updatedAt', 'modifiedAt', 'createdAt']) {
    const timestamp = getValue(values, [key]);
    if (timestamp instanceof Date) {
      if (!Number.isNaN(timestamp.getTime())) {
        return timestamp.getTime();
      }
      continue;
    }
    if (typeof timestamp === 'string' || typeof timestamp === 'number') {
      const parsedTimestamp = Date.parse(String(timestamp));
      if (!Number.isNaN(parsedTimestamp)) {
        return parsedTimestamp;
      }
    }
  }
  return null;
}

function getNumericRecordId(value: unknown): number | null {
  const recordId = String(value ?? '').trim();
  return /^\d+$/.test(recordId) ? Number(recordId) : null;
}

function isLaterSnapshot(
  candidate: { updatedAt: number | null; recordId: number | null; index: number },
  current: { updatedAt: number | null; recordId: number | null; index: number },
): boolean {
  if (candidate.updatedAt !== null || current.updatedAt !== null) {
    if (candidate.updatedAt === null) {
      return false;
    }
    if (current.updatedAt === null || candidate.updatedAt !== current.updatedAt) {
      return current.updatedAt === null || candidate.updatedAt > current.updatedAt;
    }
  }

  if (candidate.recordId !== null || current.recordId !== null) {
    if (candidate.recordId === null) {
      return false;
    }
    if (current.recordId === null || candidate.recordId !== current.recordId) {
      return current.recordId === null || candidate.recordId > current.recordId;
    }
  }

  return candidate.index > current.index;
}
