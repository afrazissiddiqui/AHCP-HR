import { of } from 'rxjs';
import { AlertService } from '../../../../services/alert.service';
import {
  ApplicationFormDetail,
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../services/application-form.service';
import { CplForExecutiveComponent } from './cpl-for-executive';
import { CplForExecutiveService } from '../../../../services/cpl-for-executive.service';
import { GatePassDepartmentService } from '../../../gate-pass/gate-pass-department.service';

describe('CplForExecutiveComponent', () => {
  let alertService: jasmine.SpyObj<AlertService>;
  let applicationFormService: jasmine.SpyObj<ApplicationFormService>;
  let departmentService: jasmine.SpyObj<GatePassDepartmentService>;
  let cplForExecutiveService: jasmine.SpyObj<CplForExecutiveService>;
  let component: CplForExecutiveComponent;

  beforeEach(() => {
    alertService = jasmine.createSpyObj<AlertService>(
      'AlertService',
      ['error', 'warning', 'success', 'confirmWarning'],
    );
    alertService.confirmWarning.and.returnValue(Promise.resolve(true));
    applicationFormService = jasmine.createSpyObj<ApplicationFormService>(
      'ApplicationFormService',
      ['fetchEmployeeProfiles'],
    );
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([employeeRecord()]));
    departmentService = jasmine.createSpyObj<GatePassDepartmentService>(
      'GatePassDepartmentService',
      ['ensureLoaded'],
    );
    departmentService.ensureLoaded.and.returnValue(of([
      { id: '1', name: 'Finance' },
      { id: '2', name: 'Executive Office' },
      { id: '3', name: 'Human Resources' },
    ]));
    cplForExecutiveService = jasmine.createSpyObj<CplForExecutiveService>(
      'CplForExecutiveService',
      [
        'addCplForExecutive',
        'updateCplForExecutive',
        'deleteCplForExecutive',
        'fetchCplForExecutiveList',
      ],
    );
    cplForExecutiveService.addCplForExecutive.and.returnValue(of({ status: true }));
    cplForExecutiveService.updateCplForExecutive.and.returnValue(of({ status: true }));
    cplForExecutiveService.deleteCplForExecutive.and.returnValue(of({ status: true }));
    cplForExecutiveService.fetchCplForExecutiveList.and.returnValue(of([]));
    component = new CplForExecutiveComponent(
      alertService,
      applicationFormService,
      departmentService,
      cplForExecutiveService,
    );
    component.ngOnInit();
  });

  it('populates department and branch when an Application Form employee is selected', () => {
    component.onEmployeeCodeInput('EMP-001');
    const employee = component.codeSuggestions()[0];

    expect(employee).toBeDefined();
    if (!employee) {
      throw new Error('Expected the employee search to return the matching profile.');
    }
    component.selectEmployee(employee);

    expect(component.employeeCode).toBe('EMP-001');
    expect(component.employeeName).toBe('Alex Executive');
    expect(component.department).toBe('Executive Office');
    expect(component.branch).toBe('AHCP_HO');
    expect(component.branchCode).toBe('2');
  });

  it('loads department options and filters them as the user searches', () => {
    expect(departmentService.ensureLoaded).toHaveBeenCalled();
    expect(component.departmentOptions()).toEqual([
      'Finance',
      'Executive Office',
      'Human Resources',
    ]);

    component.onDepartmentInput('human');

    expect(component.departmentSuggestions()).toEqual(['Human Resources']);
    component.selectDepartment('Human Resources');
    expect(component.department).toBe('Human Resources');
    expect(component.departmentSearchText).toBe('Human Resources');
    expect(component.departmentSuggestionsOpen()).toBe(false);
  });

  it('submits the API payload with branch code and inclusive date-range day counts', () => {
    component.onEmployeeCodeInput('EMP-001');
    const employee = component.codeSuggestions()[0];
    if (!employee) {
      throw new Error('Expected the employee search to return the matching profile.');
    }
    component.selectEmployee(employee);
    component.dateRanges[0] = { dateFrom: '2026-12-01', dateTo: '2026-12-02' };
    component.addDateRange();
    component.dateRanges[1] = { dateFrom: '2026-12-05', dateTo: '2026-12-05' };
    component.workDone = 'Year-end executive audit and reporting.';

    component.onSubmit();

    expect(cplForExecutiveService.addCplForExecutive).toHaveBeenCalledWith({
      employee_code: 'EMP-001',
      employee_name: 'Alex Executive',
      department: 'Executive Office',
      branch: '2',
      date_ranges: [
        { date_from: '2026-12-01', date_to: '2026-12-02', number_of_days: 2 },
        { date_from: '2026-12-05', date_to: '2026-12-05', number_of_days: 1 },
      ],
      work_done: 'Year-end executive audit and reporting.',
    });
    expect(alertService.success).toHaveBeenCalled();
    expect(component.employeeCode).toBe('');
  });

  it('loads a record for editing and sends the update request with its ID', () => {
    const record = {
      id: '1',
      values: {
        employee_code: 'Emp-00000020',
        employee_name: 'Abdul Hafeez Babar',
        department: 'Administrative',
        branch: '3',
        date_ranges: [
          { date_from: '2026-12-01', date_to: '2026-12-05', number_of_days: 5 },
        ],
        work_done: 'Updated executive audit deliverables (5 days).',
      },
    };

    component.editRecord(record);
    expect(component.editingRecordId()).toBe('1');
    expect(component.branchCode).toBe('3');

    component.onSubmit();

    expect(cplForExecutiveService.updateCplForExecutive).toHaveBeenCalledWith('1', {
      employee_code: 'Emp-00000020',
      employee_name: 'Abdul Hafeez Babar',
      department: 'Administrative',
      branch: '3',
      date_ranges: [
        { date_from: '2026-12-01', date_to: '2026-12-05', number_of_days: 5 },
      ],
      work_done: 'Updated executive audit deliverables (5 days).',
    });
    expect(cplForExecutiveService.addCplForExecutive).not.toHaveBeenCalled();
    expect(component.editingRecordId()).toBeNull();
  });

  it('asks for confirmation before deleting a saved record', async () => {
    const record = {
      id: '1',
      values: {
        employee_name: 'Abdul Hafeez Babar',
      },
    };

    component.deleteRecord(record);
    await Promise.resolve();

    expect(alertService.confirmWarning).toHaveBeenCalled();
    expect(cplForExecutiveService.deleteCplForExecutive).toHaveBeenCalledWith('1');
    expect(alertService.success).toHaveBeenCalledWith(
      'Deleted',
      'CPL for Executive record deleted successfully.',
    );
  });

  it('calculates inclusive calendar days for each range and ignores reversed ranges', () => {
    const range = component.dateRanges[0];
    if (!range) {
      throw new Error('Expected the form to start with one date range.');
    }
    range.dateFrom = '2026-03-10';
    range.dateTo = '2026-03-12';
    expect(component.numberOfDaysFor(range)).toBe(3);

    range.dateTo = '2026-03-10';
    expect(component.numberOfDaysFor(range)).toBe(1);

    range.dateTo = '2026-03-09';
    expect(component.numberOfDaysFor(range)).toBeNull();
  });

  it('adds and removes date ranges without allowing the last range to be removed', () => {
    component.addDateRange();
    expect(component.dateRanges).toHaveSize(2);

    component.removeDateRange(1);
    component.removeDateRange(0);

    expect(component.dateRanges).toHaveSize(1);
  });

  it('loads CPL for Executives records through the list service', () => {
    cplForExecutiveService.fetchCplForExecutiveList.and.returnValue(of([
      {
        id: '12',
        values: {
          employee_code: 'EMP-001',
          employee_name: 'Alex Executive',
          synced_days: 2,
          date_ranges: [
            { date_from: '2026-12-01', date_to: '2026-12-02', number_of_days: 2 },
          ],
          work_done: 'Reviewed operations',
        },
      },
    ]));

    component.ngOnInit();

    expect(component.cplRecords()).toHaveSize(1);
    expect(component.cplListColumns().map((column) => column.key)).toEqual([
      'employee_code',
      'employee_name',
      '__from_date',
      '__to_date',
      'work_done',
    ]);
    expect(component.cplCellValue(component.cplRecords()[0], 'employee_code')).toBe('EMP-001');
    expect(component.cplCellValue(component.cplRecords()[0], '__from_date')).toBe('2026-12-01');
    expect(component.cplCellValue(component.cplRecords()[0], '__to_date')).toBe('2026-12-02');
  });
});

function employeeRecord(): ApplicationFormRecord {
  return {
    EmployeeCode: 'EMP-001',
    EmployeeName: 'Alex Executive',
    Department: 'Finance',
    EmployeeNature: '',
    Designation: '',
    ReportingManager: '',
    EmploymentType: '',
    EmploymentStatus: '',
    EmploymentCategory: '',
    status: '',
    detail: {
      personalInfo: {
        departmentInAhcp: 'Executive Office',
        branchLocation: '2',
      },
      loginDetails: {
        employeeCode: 'EMP-001',
      },
    } as ApplicationFormDetail,
  };
}
