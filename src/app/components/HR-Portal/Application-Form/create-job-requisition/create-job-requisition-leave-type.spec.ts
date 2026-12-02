import '@angular/compiler';
import { WritableSignal, signal } from '@angular/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { of } from 'rxjs';
import { CreateJobRequisitionComponent } from './create-job-requisition';
import { LeaveTypeRecord } from '../../../../services/leave-type.service';

interface LeaveManagementRow {
  leaveType: string;
  leavesAllocated: string;
  leavesAvailed: string;
}

interface LeaveTypeComponentState {
  leaveTypeOptions: WritableSignal<LeaveTypeRecord[]>;
  leaveManagementRows: WritableSignal<LeaveManagementRow[]>;
  leaveTypeService: { fetchLeaveTypes: () => ReturnType<typeof of<LeaveTypeRecord[]>> };
  cdr: { markForCheck: () => void };
  alertService: { error: (title: string, message: string) => void };
  loadLeaveTypeOptions: () => void;
  ensureCplLeaveManagementRows: () => void;
}

describe('CreateJobRequisitionComponent leave type labels', () => {
  let component: LeaveTypeComponentState;

  beforeEach(() => {
    component = Object.create(
      CreateJobRequisitionComponent.prototype,
    ) as LeaveTypeComponentState;
    component.leaveTypeOptions = signal([]);
    component.leaveManagementRows = signal([
      { leaveType: 'CPL', leavesAllocated: '8', leavesAvailed: '2' },
    ]);
    component.leaveTypeService = {
      fetchLeaveTypes: () =>
        of([
          {
            id: 33,
            name: 'CPL',
            code: 'CPL',
            description: '',
            status: 1,
          },
          {
            id: 34,
            type: '01',
            name: 'CPL ( Daily Adjustment)',
            code: 'CPL ( Daily Adjustment)',
            description: 'Special to be adjusted against OT days within month.',
            status: 1,
          },
        ]),
    };
    component.cdr = { markForCheck: () => undefined };
    component.alertService = { error: () => undefined };
  });

  it('adds Daily Adjustment as a separate row and preserves the CPL balance when types load', () => {
    component.loadLeaveTypeOptions();

    expect(component.leaveManagementRows()).toEqual([
      {
        leaveType: 'CPL',
        leavesAllocated: '8',
        leavesAvailed: '2',
      },
      {
        leaveType: 'CPL ( Daily Adjustment)',
        leavesAllocated: '0',
        leavesAvailed: '0',
      },
    ]);
  });

  it('adds both CPL rows to an employee profile with no existing leave rows', () => {
    component.loadLeaveTypeOptions();
    component.leaveManagementRows.set([
      { leaveType: '', leavesAllocated: '', leavesAvailed: '' },
    ]);

    component.ensureCplLeaveManagementRows();

    expect(component.leaveManagementRows()).toEqual([
      { leaveType: 'CPL', leavesAllocated: '0', leavesAvailed: '0' },
      {
        leaveType: 'CPL ( Daily Adjustment)',
        leavesAllocated: '0',
        leavesAvailed: '0',
      },
      { leaveType: '', leavesAllocated: '', leavesAvailed: '' },
    ]);
  });
});
