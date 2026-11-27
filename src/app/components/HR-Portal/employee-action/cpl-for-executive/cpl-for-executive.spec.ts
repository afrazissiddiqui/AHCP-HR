import { of } from 'rxjs';
import { AlertService } from '../../../../services/alert.service';
import {
  ApplicationFormDetail,
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../services/application-form.service';
import { CplForExecutiveComponent } from './cpl-for-executive';

describe('CplForExecutiveComponent', () => {
  let applicationFormService: jasmine.SpyObj<ApplicationFormService>;
  let component: CplForExecutiveComponent;

  beforeEach(() => {
    const alertService = jasmine.createSpyObj<AlertService>('AlertService', ['error', 'warning']);
    applicationFormService = jasmine.createSpyObj<ApplicationFormService>(
      'ApplicationFormService',
      ['fetchEmployeeProfiles'],
    );
    applicationFormService.fetchEmployeeProfiles.and.returnValue(of([employeeRecord()]));
    component = new CplForExecutiveComponent(alertService, applicationFormService);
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

  it('calculates inclusive calendar days and ignores reversed date ranges', () => {
    component.dateFrom = '2026-03-10';
    component.dateTo = '2026-03-12';
    expect(component.numberOfDays).toBe(3);

    component.dateTo = '2026-03-10';
    expect(component.numberOfDays).toBe(1);

    component.dateTo = '2026-03-09';
    expect(component.numberOfDays).toBeNull();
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
