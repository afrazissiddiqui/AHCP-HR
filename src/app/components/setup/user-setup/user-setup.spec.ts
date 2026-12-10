import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { UserSetupComponent } from './user-setup';
import { UserSetupService } from '../../../services/user-setup.service';
import { ApplicationFormService } from '../../../services/application-form.service';
import { AlertService } from '../../../services/alert.service';
import { GatePassDepartmentService } from '../../gate-pass/gate-pass-department.service';

describe('UserSetupComponent', () => {
  let fixture: ComponentFixture<UserSetupComponent>;
  let component: UserSetupComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [UserSetupComponent],
      providers: [
        {
          provide: UserSetupService,
          useValue: {
            fetchUsers: () => of([]),
            addUser: () => of({}),
            updateUser: () => of({}),
            deleteUser: () => of({}),
          },
        },
        {
          provide: ApplicationFormService,
          useValue: {
            fetchEmployeeProfiles: () => of([]),
          },
        },
        {
          provide: GatePassDepartmentService,
          useValue: {
            ensureLoaded: () => of([
              { id: '1', name: 'Finance' },
              { id: '2', name: 'Information Technology' },
              { id: '3', name: 'Human Resources' },
            ]),
            resolveDepartmentName: (value: string) => {
              const names: Record<string, string> = {
                '1': 'Finance',
                '2': 'Information Technology',
                '3': 'Human Resources',
              };
              return names[value] ?? value;
            },
          },
        },
        {
          provide: AlertService,
          useValue: {
            validation: () => Promise.resolve(),
            error: () => Promise.resolve(),
            success: () => Promise.resolve(),
            warning: () => Promise.resolve(),
            confirm: () => Promise.resolve({ isConfirmed: false }),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UserSetupComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows employee-code suggestions even when the employee name is missing', () => {
    component.employeeProfiles.set([
      { EmployeeCode: 'EMP-00001', EmployeeName: '' } as any,
      { EmployeeCode: 'EMP-00002', EmployeeName: 'Alice Johnson' } as any,
    ]);
    component.employeeCodeSearchText.set('EMP');

    const codes = component.employeeCodeOptions().map((option) => option.code);

    expect(codes).toContain('EMP-00001');
    expect(codes).toContain('EMP-00002');
  });

  it('shows matching departments in a dropdown and writes the selected value to the form', () => {
    component.formFields.set(['department']);
    component.formModel.set({ department: 'it' });
    component.onDepartmentInputFocus();
    fixture.detectChanges();

    const optionElements = fixture.nativeElement.querySelectorAll('.department-option') as NodeListOf<HTMLButtonElement>;
    const options = Array.from(optionElements).map((option) => option.textContent?.trim());

    expect(options).toEqual(['Information Technology']);

    component.selectDepartment('department', 'Information Technology');
    expect(component.fieldValue('department')).toBe('Information Technology');
    expect(component.departmentInputFocused()).toBe(false);
  });

  it('auto-fills department from the employee profile when editing a user', () => {
    component.formFields.set(['employee_code', 'department']);
    component.employeeProfiles.set([
      {
        EmployeeCode: 'EMP-00001',
        EmployeeName: 'Alice Johnson',
        Department: '2',
      } as any,
    ]);

    component.startEdit({
      id: 1,
      employee_code: 'EMP-00001',
      name: 'Alice Johnson',
      email: 'alice@example.com',
    });

    expect(component.fieldValue('department')).toBe('Information Technology');
  });

  it('auto-fills department when an employee code is selected', () => {
    component.formFields.set(['employee_code', 'department']);
    component.formModel.set({ department: 'Old Department' });
    component.employeeProfiles.set([
      {
        EmployeeCode: 'EMP-00002',
        EmployeeName: 'Bob Smith',
        Department: '3',
      } as any,
    ]);

    component.selectEmployeeCode('EMP-00002');

    expect(component.fieldValue('department')).toBe('Human Resources');
  });

  it('allows the add-user panel to be widened beyond the default editor width', () => {
    component.resizePanel(560);

    expect(component.editorWidth()).toBe(560);
    expect(component.editorWidth()).toBeGreaterThan(400);
  });
});
