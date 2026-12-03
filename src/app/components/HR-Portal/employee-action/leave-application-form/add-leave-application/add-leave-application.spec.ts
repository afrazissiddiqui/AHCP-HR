import '@angular/compiler';
import { ChangeDetectorRef, WritableSignal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { of } from 'rxjs';
import { AddLeaveApplicationComponent } from './add-leave-application';
import {
  ApplicationFormDetail,
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../../services/application-form.service';
import { AlertService } from '../../../../../services/alert.service';
import { FormDraftService } from '../../../../../services/form-draft.service';
import { LeaveApplicationRecord, LeaveApplicationService } from '../../../../../services/leave-application.service';
import { LeaveTypeRecord, LeaveTypeService } from '../../../../../services/leave-type.service';

interface LeaveManagementComponentState {
  leaveTypeOptions: WritableSignal<LeaveTypeRecord[]>;
  selectedEmployeeRecord: WritableSignal<ApplicationFormRecord | null>;
  selectedEmployeeLeaveRows: () => ApplicationFormDetail['leaveManagement'];
  leaveType: WritableSignal<string>;
  formNumber: WritableSignal<string>;
  employeeId: WritableSignal<string>;
  employeeName: WritableSignal<string>;
  fromDate: WritableSignal<string>;
  toDate: WritableSignal<string>;
  totalLeaveDaysRequested: WritableSignal<number | null>;
  selectedLeaveTypeTotalLeaves: WritableSignal<number | null>;
  selectedLeaveTypeLeavesAvailed: WritableSignal<number | null>;
  selectedLeaveTypeRemainingLeaves: WritableSignal<number | null>;
  saving: WritableSignal<boolean>;
  save: () => void;
  submitPayload: () => void;
}

describe('AddLeaveApplicationComponent Leave Management rows', () => {
  let component: AddLeaveApplicationComponent;
  let state: LeaveManagementComponentState;
  let warningMessages: string[];
  let queriedLeaveTypes: Array<string | undefined>;
  let existingApplications: LeaveApplicationRecord[];

  beforeEach(() => {
    warningMessages = [];
    queriedLeaveTypes = [];
    existingApplications = [];
    component = new AddLeaveApplicationComponent(
      {} as Router,
      {} as ActivatedRoute,
      {
        error: () => undefined,
        warning: (_title: string, message: string) => warningMessages.push(message),
      } as unknown as AlertService,
      {
        fetchLeaveApplicationsForEmployee: (...args: [string, string, string, string?]) => {
          queriedLeaveTypes.push(args[3]);
          return of(existingApplications);
        },
      } as unknown as LeaveApplicationService,
      {} as ApplicationFormService,
      {} as LeaveTypeService,
      { markForCheck: () => undefined } as ChangeDetectorRef,
      {} as unknown as FormDraftService,
    );
    state = component as unknown as LeaveManagementComponentState;
    state.leaveTypeOptions.set([
      {
        id: 32,
        type: '01',
        name: 'Annual Leave',
        code: 'Annual Leave',
        description: '',
        status: 1,
      },
      {
        id: 33,
        type: '01',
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
    ]);
  });

  it('adds the active CPL type for each employee who does not already have a row', () => {
    state.selectedEmployeeRecord.set({
      detail: { leaveManagement: [] },
    } as unknown as ApplicationFormRecord);

    expect(state.selectedEmployeeLeaveRows()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          leaveType: 'CPL',
          leavesAllocated: '0',
          leavesAvailed: '0',
          remainingLeave: '0',
        }),
        expect.objectContaining({
          leaveType: 'CPL ( Daily Adjustment)',
          leavesAllocated: '0',
          leavesAvailed: '0',
          remainingLeave: '0',
        }),
      ]),
    );

    state.selectedEmployeeRecord.set({
      detail: {
        leaveManagement: [
          {
            leaveType: 'Annual Leave',
            leavesAllocated: '14',
            leavesAvailed: '2',
            remainingLeave: '12',
          },
        ],
      },
    } as unknown as ApplicationFormRecord);

    expect(state.selectedEmployeeLeaveRows()).toEqual([
      {
        leaveType: 'Annual Leave',
        leavesAllocated: '14',
        leavesAvailed: '2',
        remainingLeave: '12',
      },
      expect.objectContaining({ leaveType: 'CPL' }),
      expect.objectContaining({ leaveType: 'CPL ( Daily Adjustment)' }),
    ]);
  });

  it('keeps CPL allocation separate from the Daily Adjustment default row', () => {
    const cplRow = {
      leaveType: 'CPL',
      leavesAllocated: '8',
      leavesAvailed: '3',
      remainingLeave: '5',
    };
    state.selectedEmployeeRecord.set({
      detail: { leaveManagement: [cplRow] },
    } as unknown as ApplicationFormRecord);

    expect(state.selectedEmployeeLeaveRows()).toEqual([
      cplRow,
      {
        leaveType: 'CPL ( Daily Adjustment)',
        leavesAllocated: '0',
        leavesAvailed: '0',
        remainingLeave: '0',
      },
    ]);
  });

  it('allows Daily Adjustment with zero balance while retaining CPL balance validation', () => {
    const formState = state;
    formState.formNumber.set('LR-1');
    formState.employeeId.set('EMP-1');
    formState.employeeName.set('Employee One');
    formState.fromDate.set('2026-12-02');
    formState.toDate.set('2026-12-02');
    formState.totalLeaveDaysRequested.set(1);
    formState.selectedEmployeeRecord.set({} as unknown as ApplicationFormRecord);
    formState.selectedLeaveTypeTotalLeaves.set(0);
    formState.selectedLeaveTypeLeavesAvailed.set(0);
    formState.selectedLeaveTypeRemainingLeaves.set(0);

    let submitted = false;
    formState.submitPayload = () => {
      submitted = true;
    };

    formState.leaveType.set('CPL ( Daily Adjustment)');
    formState.save();

    expect(submitted).toBe(true);
    expect(warningMessages).toEqual([]);
    expect(queriedLeaveTypes).toEqual([undefined, undefined]);

    formState.saving.set(false);
    submitted = false;
    formState.leaveType.set('CPL');
    formState.save();

    expect(submitted).toBe(false);
    expect(warningMessages).toContain(
      'Requested leave days exceed the remaining leave balance for the selected leave type.',
    );
  });

  it('blocks submission when the employee already has leave on an overlapping date', () => {
    existingApplications = [{
      Id: 42,
      EmployeeId: 'EMP-1',
      EmployeeName: 'Employee One',
      FromDate: '2026-12-03',
      ToDate: '2026-12-05',
      RequestStatus: 'Submitted',
      LeaveType: 'Annual Leave',
    } as LeaveApplicationRecord];

    state.leaveType.set('Annual Leave');
    state.formNumber.set('LR-2');
    state.employeeId.set('EMP-1');
    state.employeeName.set('Employee One');
    state.fromDate.set('2026-12-03');
    state.toDate.set('2026-12-04');
    state.totalLeaveDaysRequested.set(2);
    state.selectedEmployeeRecord.set({} as unknown as ApplicationFormRecord);
    state.selectedLeaveTypeTotalLeaves.set(10);
    state.selectedLeaveTypeLeavesAvailed.set(2);
    state.selectedLeaveTypeRemainingLeaves.set(8);

    let submitted = false;
    state.submitPayload = () => {
      submitted = true;
    };

    state.save();

    expect(submitted).toBe(false);
    expect(warningMessages).toContain(
      'The employee already has a leave application that overlaps one of the selected dates.',
    );
  });
});
