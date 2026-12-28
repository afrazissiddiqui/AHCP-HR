import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationFormService } from './application-form.service';
import { glAccountBranchLabel } from '../components/setup/gl-account-determination/gl-account-branch.options';

describe('ApplicationFormService', () => {
  let service: ApplicationFormService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ApplicationFormService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ApplicationFormService);
  });

  it('continues from the intended sequence when the list includes a later outlier cluster', () => {
    (service as any).applicationRecords.set([
      { EmployeeCode: 'Emp-00000254' },
      { EmployeeCode: 'Emp-00003312' },
      { EmployeeCode: 'Emp-00003313' },
      { EmployeeCode: 'Emp-00003314' },
    ]);

    expect(service.getNextEmployeeCode()).toBe(255);
  });

  it('normalizes the legacy employee code to the required format', () => {
    expect(service.normalizeEmployeeCodeValue('Emp-00003283')).toBe('Emp-00000254');
  });

  it('excludes inactive employees by default but keeps them available when requested', () => {
    let defaultRecords: ReturnType<typeof service.getApplicationRecords> = [];
    service.fetchEmployeeProfiles().subscribe((records) => {
      defaultRecords = records;
    });

    const httpMock = TestBed.inject(HttpTestingController);
    const request = httpMock.expectOne((req) =>
      req.method === 'GET' && req.url.endsWith('/api/employee-profile-list'),
    );
    request.flush([
      {
        id: 1,
        employeeCode: 'Emp-00000001',
        personalInfo: { employmentStatus: 'Permanent' },
        loginDetails: { status: '1' },
      },
      {
        id: 2,
        employeeCode: 'Emp-00000002',
        personalInfo: { employmentStatus: 'Contractual' },
        loginDetails: { status: 'Inactive' },
      },
      {
        id: 3,
        employeeCode: 'Emp-00000003',
        loginDetails: { status: '3' },
      },
    ]);

    expect(defaultRecords.map((record) => record.EmployeeCode)).toEqual(['Emp-00000001']);
    expect(service.getApplicationRecords().map((record) => record.EmployeeCode)).toEqual([
      'Emp-00000001',
    ]);
    expect(service.getApplicationRecords({ includeInactive: true }).map((record) => record.EmployeeCode))
      .toEqual(['Emp-00000001', 'Emp-00000002', 'Emp-00000003']);
  });

  it('refreshes cached employee availability when the profile status is saved', () => {
    const profile = (service as any).mapApiItemToFullRecord({
      id: 1,
      employeeCode: 'Emp-00000001',
      personalInfo: { employmentStatus: 'Permanent' },
      loginDetails: { status: '1' },
    });
    service.addApplicationRecord(profile);

    service.upsertApplicationRecord({
      ...profile,
      detail: {
        ...profile.detail,
        loginDetails: { ...profile.detail.loginDetails, status: '3' },
      },
    });

    expect(service.getApplicationRecords()).toEqual([]);
    expect(service.getApplicationRecords({ includeInactive: true })[0].isInactive).toBeTrue();
  });

  it('remaps the outlier employee codes to the intended sequence', () => {
    expect(service.normalizeEmployeeCodeValue('Emp-00003312')).toBe('Emp-00000255');
    expect(service.normalizeEmployeeCodeValue('Emp-00003313')).toBe('Emp-00000256');
    expect(service.normalizeEmployeeCodeValue('Emp-00003314')).toBe('Emp-00000257');
  });

  it('resolves a unique one-word login name to the matching full employee name', () => {
    (service as any).applicationRecords.set([
      {
        EmployeeCode: 'Emp-00000011',
        EmployeeName: 'Manzoor Ahmad',
        detail: {
          personalInfo: { personName: 'Manzoor Ahmad' },
          loginDetails: { employeeName: 'Manzoor Ahmad', userId: '00000011' },
        },
      },
      {
        EmployeeCode: 'Emp-00000012',
        EmployeeName: 'Ayesha Khan',
        detail: {
          personalInfo: { personName: 'Ayesha Khan' },
          loginDetails: { employeeName: 'Ayesha Khan', userId: '00000012' },
        },
      },
    ]);

    expect(service.getSignedInUserRecord('portal-user-42', 'manzoor')?.EmployeeCode)
      .toBe('Emp-00000011');
  });

  it('does not resolve an ambiguous one-word login name to another employee', () => {
    (service as any).applicationRecords.set([
      { EmployeeCode: 'Emp-00000011', EmployeeName: 'Manzoor Ahmad' },
      { EmployeeCode: 'Emp-00000012', EmployeeName: 'Manzoor Ali' },
    ]);

    expect(service.getSignedInUserRecord('portal-user-42', 'manzoor')).toBeUndefined();
  });

  it('loads Cost Center from nested remuneration data for profile updates', () => {
    const record = (service as any).mapApiItemToFullRecord({
      id: 7,
      employeeCode: 'Emp-00000001',
      remuneration: { costCenter: 'CC-124' },
    });

    expect(record.detail.personalInfo.costCenter).toBe('CC-124');
    expect(record.detail.requisition.costCenter).toBe('CC-124');
  });

  it('prefers the selected AHCP department when building the employee profile payload', () => {
    const record = (service as any).mapApiItemToFullRecord({});
    record.detail.personalInfo.departmentInAhcp = '  Human Resources  ';
    record.detail.requisition.department = 'No Selection';

    const payload = service.buildFlatEmployeeProfilePayload(record.detail);

    expect(payload.department).toBe('Human Resources');
    expect(payload.departmentInAhcp).toBe('Human Resources');
  });

  it('ignores No Selection and falls back to a real requisition department', () => {
    const record = (service as any).mapApiItemToFullRecord({});
    record.detail.personalInfo.departmentInAhcp = ' no selection ';
    record.detail.requisition.department = 'Finance';

    const payload = service.buildFlatEmployeeProfilePayload(record.detail);

    expect(payload.department).toBe('Finance');
    expect(payload.departmentInAhcp).toBe('Finance');
  });

  it('loads departmentInAhcp before the legacy department and ignores No Selection', () => {
    const selectedDepartment = (service as any).mapApiItemToFullRecord({
      department: 'No Selection',
      departmentInAhcp: 'Human Resources',
    });
    const legacyDepartment = (service as any).mapApiItemToFullRecord({
      department: 'Finance',
      department_in_ahcp: 'No Selection',
    });

    expect(selectedDepartment.detail.personalInfo.departmentInAhcp).toBe('Human Resources');
    expect(legacyDepartment.detail.personalInfo.departmentInAhcp).toBe('Finance');
  });

  it('uses branchLocation, not branchName, for the profile Branch dropdown', () => {
    const expectedBranches = [
      ['1', '3', 'AHCP_Faisalabad'],
      ['02', '2', 'AHCP_HO'],
      ['3', '1', 'AHCP_Peshawar'],
    ];

    for (const [responseBranch, dropdownBranch, expectedLabel] of expectedBranches) {
      const record = (service as any).mapApiItemToFullRecord({
        branchLocation: responseBranch,
        branchName: null,
      });

      expect(record.detail.personalInfo.branchLocation).toBe(dropdownBranch);
      expect(glAccountBranchLabel(record.detail.personalInfo.branchLocation)).toBe(expectedLabel);
      expect(service.buildFlatEmployeeProfilePayload(record.detail).branchLocation).toBe(dropdownBranch);
    }
  });

  it('posts only branchLocation even when requisition location is set', () => {
    const record = (service as any).mapApiItemToFullRecord({
      personalInfo: { branchLocation: '' },
      branchLocation: '',
      branchName: null,
    });
    record.detail.requisition.location = '3';
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);

    expect(record.detail.personalInfo.branchLocation).toBe('');
    expect(payload.branchLocation).toBe('');
  });

  it('preserves zero maximum loan capacity and serializes it as maximumLoanCapacity', () => {
    const record = (service as any).mapApiItemToFullRecord({
      id: 7,
      employeeCode: 'Emp-00000001',
      remuneration: {
        loanAmountAllowed: '10000000.00',
        maximumLoanCapacity: '0.00',
        maximumLoanAllowed: '5000',
      },
    });
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);
    const serializedPayload = (service as any).serializeEmployeeProfilePayload(payload);

    expect(record.detail.remuneration.maximumLoanCapacity).toBe('0.00');
    expect(payload.maximumLoanCapacity).toBe('0.00');
    expect(serializedPayload.maximumLoanCapacity).toBe('0.00');
    expect(Object.prototype.hasOwnProperty.call(serializedPayload, 'loanAmountAllowed')).toBeFalse();
    expect(Object.prototype.hasOwnProperty.call(serializedPayload, 'maximumLoanAllowed')).toBeFalse();
    expect(serializedPayload.remuneration.maximumLoanCapacity).toBe('0.00');
    expect(Object.prototype.hasOwnProperty.call(serializedPayload.remuneration, 'loanAmountAllowed')).toBeFalse();
    expect(Object.prototype.hasOwnProperty.call(serializedPayload.remuneration, 'maximumLoanAllowed')).toBeFalse();
  });

  it('serializes the edited maximum loan capacity instead of a stale zero legacy value', () => {
    const record = (service as any).mapApiItemToFullRecord({
      id: 7,
      employeeCode: 'Emp-00000001',
      remuneration: {
        loanAmountAllowed: '0.00',
        maximumLoanCapacity: '0.00',
      },
    });
    record.detail.remuneration.maximumLoanCapacity = '5000';

    const payload = service.buildFlatEmployeeProfilePayload(record.detail);
    service.updateEmployeeProfile(7, payload).subscribe();

    const httpMock = TestBed.inject(HttpTestingController);
    const request = httpMock.expectOne((req) => req.url.endsWith('/employee-profile-update/7'));

    expect(request.request.body.maximumLoanCapacity).toBe('5000');
    expect(request.request.body.remuneration.maximumLoanCapacity).toBe('5000');
    expect(Object.prototype.hasOwnProperty.call(request.request.body, 'loanAmountAllowed')).toBeFalse();
    expect(Object.prototype.hasOwnProperty.call(request.request.body.remuneration, 'loanAmountAllowed')).toBeFalse();
    request.flush({});
  });

  it('sends the Login Detail legacy code as ExtEmpNo on add and update', () => {
    const record = (service as any).mapApiItemToFullRecord({
      id: 7,
      employeeCode: 'Emp-00000001',
    });
    record.detail.loginDetails.legacyCode = '3';
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);

    service.addEmployeeProfile(payload).subscribe();
    const addRequest = TestBed.inject(HttpTestingController).expectOne((req) =>
      req.url.endsWith('/employee-profile-add'),
    );
    expect(addRequest.request.body.ExtEmpNo).toBe('3');
    addRequest.flush({});

    service.updateEmployeeProfile(7, payload).subscribe();
    const updateRequest = TestBed.inject(HttpTestingController).expectOne((req) =>
      req.url.endsWith('/employee-profile-update/7'),
    );
    expect(updateRequest.request.body.ExtEmpNo).toBe('3');
    updateRequest.flush({});
  });

  it('maps shift and overtime applicability aliases to the employee profile flags', () => {
    const rootFlags = (service as any).mapApiItemToFullRecord({
      employeeCode: 'EMP-001',
      personName: 'Nouman Ahmad Riaz',
      employee_shift_applicable: 'Yes',
      overtime_applicable: 'Yes',
    });
    const nestedFlags = (service as any).mapApiItemToFullRecord({
      employeeCode: 'EMP-002',
      personName: 'Another Employee',
      hr_settings: { ShiftApplicable: true },
      remuneration: { OvertimeApplicable: true },
    });

    expect(rootFlags.detail.hrSettings.attendanceShiftManagement).toBe('Yes');
    expect(rootFlags.detail.remuneration.overTimeApplicable).toBe('Yes');
    expect(nestedFlags.detail.hrSettings.attendanceShiftManagement).toBe('Yes');
    expect(nestedFlags.detail.remuneration.overTimeApplicable).toBe('Yes');
  });

  it('always fetches roster rows from the employee-roster-list API', () => {
    service.fetchEmployeeRosterList().subscribe();

    const httpMock = TestBed.inject(HttpTestingController);
    const request = httpMock.expectOne((req) =>
      req.method === 'GET' && req.url.endsWith('/api/employee-roster-list'),
    );

    request.flush([]);
  });

  it('includes zero unannounced leaves in the employee profile payload by default', () => {
    const record = (service as any).mapApiItemToFullRecord({});
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);

    expect(payload.unanouncedLeaves).toBe(0);
    expect((service as any).serializeEmployeeProfilePayload(payload).unanouncedLeaves).toBe(0);
  });

  it('loads and preserves the unannounced leave count in employee profile updates', () => {
    const record = (service as any).mapApiItemToFullRecord({ unanouncedLeaves: 4 });
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);
    const serializedPayload = (service as any).serializeEmployeeProfilePayload(payload);

    expect(record.detail.unannouncedLeaves).toBe('4');
    expect(payload.unanouncedLeaves).toBe(4);
    expect(serializedPayload.unanouncedLeaves).toBe(4);
    expect(serializedPayload.unanounced_leaves).toBe(4);
    expect(serializedPayload.remuneration.unannouncedLeaves).toBe(4);
  });

  it('loads unannounced leaves from supported profile field spellings and remuneration', () => {
    const snakeCaseRecord = (service as any).mapApiItemToFullRecord({
      unannounced_leaves: 5,
    });
    const remunerationRecord = (service as any).mapApiItemToFullRecord({
      remuneration: { unannounced_leaves: 6 },
    });

    expect(snakeCaseRecord.detail.unannouncedLeaves).toBe('5');
    expect(remunerationRecord.detail.unannouncedLeaves).toBe('6');
  });

  it('loads the Unannounced Leave count from the Leave Management row and serializes that row for profile updates', () => {
    const record = (service as any).mapApiItemToFullRecord({
      unannouncedLeaves: '1',
      leaveManagementRows: [{
        leave_type: 'Unannounced Leave',
        leaves_allocated: '0',
        leaves_availed: '3',
        remaining_leave: '-3',
      }],
    });
    const payload = service.buildFlatEmployeeProfilePayload(record.detail);
    const serializedPayload = (service as any).serializeEmployeeProfilePayload(payload);

    expect(record.detail.unannouncedLeaves).toBe('3');
    expect(payload.unanouncedLeaves).toBe(3);
    const leaveManagement = serializedPayload.leaveManagement as Array<Record<string, unknown>>;
    expect(leaveManagement.length).toBe(1);
    expect(leaveManagement[0]).toEqual(jasmine.objectContaining({
      leaveType: 'Unannounced Leave',
      leave_type: 'Unannounced Leave',
      leavesAvailed: '3',
      leaves_availed: '3',
      remainingLeave: '-3',
      remaining_leave: '-3',
    }));
    expect(serializedPayload.leaveManagementRows).toEqual(serializedPayload.leaveManagement);
    expect(serializedPayload.leave_management).toEqual(serializedPayload.leaveManagement);
  });

  it('includes a null Cost Center in the employee profile update body', () => {
    service.updateEmployeeProfile(7, { costCenter: null, flag: '1' } as any).subscribe();

    const httpMock = TestBed.inject(HttpTestingController);
    const request = httpMock.expectOne((req) => req.url.endsWith('/employee-profile-update/7'));

    expect(request.request.body.costCenter).toBeNull();
    expect(request.request.body.remuneration.costCenter).toBeNull();
    expect(request.request.body.flag).toBe('1');
    request.flush({});
  });
});