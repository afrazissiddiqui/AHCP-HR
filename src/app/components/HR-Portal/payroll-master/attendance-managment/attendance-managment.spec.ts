import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  attendanceSearchUserId,
  buildAttendanceCsv,
  buildDateRangeAttendanceExportRows,
  calculateLeaveOverlapDays,
  indexLeaveDatesByType,
} from './attendance-managment';

describe('buildAttendanceCsv', () => {
  it('writes all columns, escapes CSV values, and prevents spreadsheet formula execution', () => {
    expect(buildAttendanceCsv(
      ['Employee Name', 'Punch Details'],
      [['=HYPERLINK("https://example.com")', 'Device "A"']],
    )).toBe('\uFEFF"Employee Name","Punch Details"\r\n"\'=HYPERLINK(""https://example.com"")","Device ""A"""');
  });
});

describe('buildDateRangeAttendanceExportRows', () => {
  it('exports one row per employee and date with separate attendance columns', () => {
    expect(
      buildDateRangeAttendanceExportRows(
        [
          {
            employeeKey: 'employee-38',
            employeeCode: 'Emp-00000038',
            employeeName: 'Muhammad Junaid',
            recordsByDate: {
              '2026-10-24': {
                status: 'Present',
                punchIn: '2026-10-24T19:11:30',
                punchOut: '2026-10-25T07:26:27',
                workingHours: '12h 15m',
                workingMinutes: 735,
              },
              '2026-10-25': {
                status: 'Absent',
                punchIn: '',
                punchOut: '',
                workingHours: '',
                workingMinutes: 0,
              },
            },
          },
        ],
        [
          { value: '2026-10-24', label: '24/Oct/26' },
          { value: '2026-10-25', label: '25/Oct/26' },
        ],
        () => null,
      ),
    ).toEqual([
      ['Emp-00000038', 'Muhammad Junaid', '24/Oct/26', 'Present', '7:11:30 PM', '7:26:27 AM', '12h 15m'],
      ['Emp-00000038', 'Muhammad Junaid', '25/Oct/26', 'Absent', '—', '—', '—'],
    ]);
  });
});

describe('attendanceSearchUserId', () => {
  it('uses exact numeric employee searches to scope date-range requests', () => {
    expect(attendanceSearchUserId('179', 'dateRange')).toBe('179');
    expect(attendanceSearchUserId(' Emp-00000179 ', 'dateRange')).toBe('Emp-00000179');
  });

  it('keeps partial text and non-date-range searches client-side', () => {
    expect(attendanceSearchUserId('Inam Ullah', 'dateRange')).toBe('');
    expect(attendanceSearchUserId('17', 'date')).toBe('');
  });
});

describe('calculateLeaveOverlapDays', () => {
  it('counts overlapping leave days within the selected attendance range', () => {
    expect(calculateLeaveOverlapDays('01/10/2026', '05/10/2026', '2026-10-01', '2026-10-31')).toBe(5);
    expect(calculateLeaveOverlapDays('2026-10-15', '2026-10-18', '2026-10-01', '2026-10-10')).toBe(0);
    expect(calculateLeaveOverlapDays('2026-10-28T00:00:00.000000Z', '2026-10-30T00:00:00.000000Z', '2026-10-01', '2026-10-31')).toBe(3);
  });
});

describe('indexLeaveDatesByType', () => {
  it('marks an Executive CPL date as paid only when the employee is absent', () => {
    const result = indexLeaveDatesByType(
      [
        { employeeKey: 'employee-20', employeeCode: 'Emp-00000020', absentDates: ['2026-12-01', '2026-12-03'] },
        { employeeKey: 'employee-21', employeeCode: 'Emp-00000021', absentDates: ['2026-12-02'] },
      ],
      [],
      '2026-12-01',
      '2026-12-31',
      [
        {
          id: '12',
          values: {
            employee_code: 'Emp-00000020',
            date_ranges: [
              { date_from: '2026-12-01', date_to: '2026-12-02', number_of_days: 2 },
            ],
          },
        },
      ],
    );

    expect([...result.get('employee-20')?.paidDates ?? []]).toEqual(['2026-12-01']);
    expect([...result.get('employee-20')?.unpaidDates ?? []]).toEqual([]);
    expect([...result.get('employee-21')?.paidDates ?? []]).toEqual([]);
  });

  it('marks unannounced leave as unpaid and other requested leave as paid on absent days only', () => {
    const result = indexLeaveDatesByType(
      [
        { employeeKey: 'employee-3', employeeCode: 'Emp-00000003', absentDates: ['2026-10-01', '2026-10-04', '2026-10-07'] },
        { employeeKey: 'employee-4', employeeCode: 'Emp-00000004', absentDates: ['2026-10-10', '2026-10-13'] },
      ],
      [
        { EmployeeId: '3', FromDate: '2026-10-01', ToDate: '2026-10-03', LeaveType: 'Annual' },
        { EmployeeId: 'Emp-00000003', FromDate: '2026-10-03', ToDate: '2026-10-05', LeaveType: 'Annual' },
        { EmployeeId: 'Emp-00000003', FromDate: '2026-10-07', ToDate: '2026-10-07', LeaveType: 'Unannounced Leave' },
        { EmployeeId: 'Emp-00000004', FromDate: '2026-10-10', ToDate: '2026-10-12', LeaveType: 'Unannounced Leave' },
      ],
      '2026-10-01',
      '2026-10-31',
    );

    expect([...result.get('employee-3')?.paidDates ?? []]).toEqual(['2026-10-01', '2026-10-04']);
    expect([...result.get('employee-3')?.unpaidDates ?? []]).toEqual(['2026-10-07']);
    expect([...result.get('employee-4')?.paidDates ?? []]).toEqual([]);
    expect([...result.get('employee-4')?.unpaidDates ?? []]).toEqual(['2026-10-10']);
  });

  it('does not match another employee leave outside the attendance range', () => {
    const result = indexLeaveDatesByType(
      [{ employeeKey: 'employee-293', employeeCode: 'Emp-00000293', absentDates: ['2026-10-10'] }],
      [
        {
          EmployeeId: 'Emp-00000115',
          FromDate: '2026-09-13T00:00:00.000000Z',
          ToDate: '2026-09-16T00:00:00.000000Z',
          LeaveType: 'Annual',
        },
      ],
      '2026-10-01',
      '2026-10-29',
    );

    expect([...result.get('employee-293')?.paidDates ?? []]).toEqual([]);
    expect([...result.get('employee-293')?.unpaidDates ?? []]).toEqual([]);
  });

  it('normalizes unannounced leave types consistently when matching daily attendance', () => {
    const result = indexLeaveDatesByType(
      [{ employeeKey: 'employee-3', employeeCode: 'Emp-00000003', absentDates: ['2026-10-07'] }],
      [{ EmployeeId: '3', FromDate: '2026-10-07', ToDate: '2026-10-07', LeaveType: 'Unannounced-Leave' }],
      '2026-10-07',
      '2026-10-07',
    );

    expect([...result.get('employee-3')?.paidDates ?? []]).toEqual([]);
    expect([...result.get('employee-3')?.unpaidDates ?? []]).toEqual(['2026-10-07']);
  });
});