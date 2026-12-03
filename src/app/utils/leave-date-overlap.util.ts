import { LeaveApplicationRecord } from '../services/leave-application.service';
import { formatDateForInput, parseSlashOrIsoDate } from './date-format.util';

export function hasOverlappingLeaveApplication(
  applications: LeaveApplicationRecord[],
  employeeId: string,
  fromDate: string,
  toDate: string,
  excludedApplicationId?: string | null,
): boolean {
  const requestedFrom = parseLeaveDate(fromDate);
  const requestedTo = parseLeaveDate(toDate);
  if (!requestedFrom || !requestedTo || requestedTo < requestedFrom) {
    return false;
  }

  const normalizedEmployeeId = employeeId.trim().toLowerCase();

  return applications.some((application) => {
    if (excludedApplicationId && String(application.Id) === excludedApplicationId) {
      return false;
    }

    const status = application.RequestStatus.trim().toLowerCase();
    if (status === 'rejected' || status === 'cancelled' || status === 'canceled') {
      return false;
    }

    const applicationEmployeeId = application.EmployeeId.trim().toLowerCase();
    if (
      normalizedEmployeeId &&
      applicationEmployeeId !== '\u2014' &&
      applicationEmployeeId !== normalizedEmployeeId
    ) {
      return false;
    }

    const existingFrom = parseLeaveDate(application.FromDate);
    const existingTo = parseLeaveDate(application.ToDate);
    if (!existingFrom || !existingTo || existingTo < existingFrom) {
      return false;
    }

    return requestedFrom <= existingTo && existingFrom <= requestedTo;
  });
}

function parseLeaveDate(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const normalized = formatDateForInput(trimmed);
  return parseSlashOrIsoDate(normalized || trimmed.replace(/\//g, '-'));
}
