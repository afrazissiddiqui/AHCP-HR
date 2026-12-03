import { LeaveApplicationRecord } from '../services/leave-application.service';
import { formatDateForInput, parseSlashOrIsoDate } from './date-format.util';

export const CPL_MONTHLY_LEAVE_DAY_LIMIT = 4;

const MILLISECONDS_PER_DAY = 86_400_000;
const CPL_LEAVE_TYPE_PATTERN = /\bcpl\b|compensatory/i;

export function isCplLeaveType(value: string): boolean {
  const normalized = value.trim();
  return CPL_LEAVE_TYPE_PATTERN.test(normalized) && !/daily\s+adjustment/i.test(normalized);
}

export function isCplDailyAdjustmentLeaveType(value: string): boolean {
  const normalized = value.trim();
  return CPL_LEAVE_TYPE_PATTERN.test(normalized) && /daily\s+adjustment/i.test(normalized);
}

export function isCplMonthlyLimitLeaveType(value: string): boolean {
  return isCplLeaveType(value) || isCplDailyAdjustmentLeaveType(value);
}

export function getCplMonthlyQueryRange(
  fromDate: string,
  toDate: string,
): { fromDate: string; toDate: string } | null {
  const from = parseLeaveDate(fromDate);
  const to = parseLeaveDate(toDate);
  if (!from || !to || to < from) {
    return null;
  }

  const start = `${from.getFullYear()}-${padDatePart(from.getMonth() + 1)}-01`;
  const endYear = to.getFullYear();
  const endMonth = to.getMonth();
  const end = `${endYear}-${padDatePart(endMonth + 1)}-${padDatePart(
    new Date(endYear, endMonth + 1, 0).getDate(),
  )}`;

  return { fromDate: start, toDate: end };
}

export function exceedsCplMonthlyLeaveDayLimit(
  applications: LeaveApplicationRecord[],
  employeeId: string,
  fromDate: string,
  toDate: string,
  excludedApplicationId?: string | null,
): boolean {
  const requestedFrom = parseLeaveDate(fromDate);
  const requestedTo = parseLeaveDate(toDate);
  if (!requestedFrom || !requestedTo || requestedTo < requestedFrom) {
    return true;
  }

  const monthlyDays = new Map<string, number>();
  const addRange = (start: Date, end: Date): void => {
    let year = start.getFullYear();
    let month = start.getMonth();
    while (year < end.getFullYear() || (year === end.getFullYear() && month <= end.getMonth())) {
      const monthStart = Date.UTC(year, month, 1);
      const monthEnd = Date.UTC(year, month + 1, 0);
      const rangeStart = Math.max(toUtcDay(start), monthStart);
      const rangeEnd = Math.min(toUtcDay(end), monthEnd);
      const monthKey = `${year}-${padDatePart(month + 1)}`;
      const daysInMonth = Math.floor((rangeEnd - rangeStart) / MILLISECONDS_PER_DAY) + 1;
      monthlyDays.set(monthKey, (monthlyDays.get(monthKey) ?? 0) + daysInMonth);

      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }
  };

  const normalizedEmployeeId = employeeId.trim().toLowerCase();
  for (const application of applications) {
    if (
      !isCplMonthlyLimitLeaveType(application.LeaveType) &&
      !isCplMonthlyLimitLeaveType(application.LeaveTypeCode ?? '')
    ) {
      continue;
    }
    if (application.RequestStatus.trim().toLowerCase() === 'rejected') {
      continue;
    }
    if (
      excludedApplicationId &&
      String(application.Id) === excludedApplicationId
    ) {
      continue;
    }

    const applicationEmployeeId = application.EmployeeId.trim().toLowerCase();
    if (
      normalizedEmployeeId &&
      applicationEmployeeId !== '\u2014' &&
      applicationEmployeeId !== normalizedEmployeeId
    ) {
      continue;
    }

    const start = parseLeaveDate(application.FromDate);
    const end = parseLeaveDate(application.ToDate);
    if (start && end && end >= start) {
      addRange(start, end);
    }
  }

  addRange(requestedFrom, requestedTo);
  return Array.from(monthlyDays.values()).some((days) => days > CPL_MONTHLY_LEAVE_DAY_LIMIT);
}

function parseLeaveDate(value: string): Date | null {
  const normalized = formatDateForInput(value);
  return normalized ? parseSlashOrIsoDate(normalized) : null;
}

function toUtcDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

function padDatePart(value: number): string {
  return String(value).padStart(2, '0');
}
