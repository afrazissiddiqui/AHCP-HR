import { of } from 'rxjs';
import { AlertService } from '../../../../services/alert.service';
import {
  ApplicationFormDetail,
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../services/application-form.service';
import { CplForExecutiveComponent } from './cpl-for-executive';
import { CplForExecutiveService } from '../../../../services/cpl-for-executive.service';

describe('CplForExecutiveComponent', () => {
  let applicationFormService: jasmine.SpyObj<ApplicationFormService>;
  let cplForExecutiveService: jasmine.SpyObj<CplForExecutiveService>;
  let component: CplForExecutiveComponent;

  beforeEach(() => {
    const alertService = jasmine.createSpyObj<AlertService>('AlertService', ['error', 'warning']);
    applicationFormService = jasmine.createSpyObj<ApplicationFormService>(
      'ApplicationFormService',
      ['fetchEmployeeProfiles'],
    );
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([employeeRecord()]));
    cplForExecutiveService = jasmine.createSpyObj<CplForExecutiveService>(
      'CplForExecutiveService',
      ['fetchCplForExecutiveList'],
    );
    cplForExecutiveService.fetchCplForExecutiveList.and.returnValue(of([]));
    component = new CplForExecutiveComponent(
      alertService,
      applicationFormService,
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
          work_done: 'Reviewed operations',
        },
      },
    ]));

    component.ngOnInit();

    expect(component.cplRecords()).toHaveSize(1);
    expect(component.cplListColumns().map((column) => column.key)).toEqual([
      'employee_code',
      'employee_name',
      'work_done',
    ]);
    expect(component.cplCellValue(component.cplRecords()[0], 'employee_code')).toBe('EMP-001');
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
