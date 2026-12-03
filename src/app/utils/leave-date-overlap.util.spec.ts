import { describe, expect, it } from 'vitest';
import { LeaveApplicationRecord } from '../services/leave-application.service';
import { hasOverlappingLeaveApplication } from './leave-date-overlap.util';

function application(overrides: Partial<LeaveApplicationRecord>): LeaveApplicationRecord {
  return {
    Id: 1,
    EmployeeId: 'EMP-1',
    FromDate: '2026-12-01',
    ToDate: '2026-12-03',
    RequestStatus: 'Submitted',
    LeaveType: 'Annual Leave',
    ...overrides,
  } as LeaveApplicationRecord;
}

describe('hasOverlappingLeaveApplication', () => {
  it('blocks overlapping leave ranges for the same employee', () => {
    expect(hasOverlappingLeaveApplication(
      [application({})],
      'EMP-1',
      '2026-12-03',
      '2026-12-05',
    )).toBe(true);
  });

  it('allows overlapping dates when the existing leave belongs to another employee', () => {
    expect(hasOverlappingLeaveApplication(
      [application({ EmployeeId: 'EMP-2' })],
      'EMP-1',
      '2026-12-03',
      '2026-12-03',
    )).toBe(false);
  });

  it('ignores rejected leave and the application being edited', () => {
    expect(hasOverlappingLeaveApplication(
      [application({ RequestStatus: 'Rejected', Id: 10 })],
      'EMP-1',
      '2026-12-01',
      '2026-12-01',
      null,
    )).toBe(false);

    expect(hasOverlappingLeaveApplication(
      [application({ Id: 10 })],
      'EMP-1',
      '2026-12-01',
      '2026-12-01',
      '10',
    )).toBe(false);
  });
});
