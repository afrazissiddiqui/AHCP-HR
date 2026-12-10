import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { vi, type Mock } from 'vitest';
import { AlertService } from '../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../services/application-form.service';
import { AuthService } from '../../services/auth.service';
import { UserSetupService } from '../../services/user-setup.service';
import { ProfilePageComponent } from './profile-page';

describe('ProfilePageComponent', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;
  let fetchUserDetail: Mock;
  let updatePassword: Mock;

  beforeEach(async () => {
    const record = {
      EmployeeName: 'Test Employee',
      EmployeeCode: 'EMP-01',
      Department: 'Operations',
      EmployeeNature: '',
      Designation: 'Officer',
      ReportingManager: '',
      EmploymentType: '',
      EmploymentStatus: '',
      EmploymentCategory: '',
      status: '',
      detail: {
        pastExperience: [],
        loginDetails: { userId: 'employee-user-id' },
      },
    } as unknown as ApplicationFormRecord;
    fetchUserDetail = vi.fn().mockReturnValue(
      of({
        name: 'Test Employee',
        email: 'portal-login@example.com',
        authorization: [{ job_specification_add: 1, job_specification_view: 0 }],
      }),
    );
    updatePassword = vi.fn().mockReturnValue(of({ status: true }));

    await TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        {
          provide: Router,
          useValue: { navigateByUrl: () => Promise.resolve(true) },
        },
        {
          provide: ApplicationFormService,
          useValue: {
            getSignedInUserRecord: () => record,
          },
        },
        {
          provide: AuthService,
          useValue: {
            getSessionUserId: () => 'employee@example.com',
            getSessionUser: () => ({ id: 30, email: 'portal-login@example.com', name: 'Test Employee' }),
          },
        },
        {
          provide: UserSetupService,
          useValue: {
            fetchUserDetail,
            updatePassword,
          },
        },
        {
          provide: AlertService,
          useValue: {
            validation: () => Promise.resolve(),
            successAndWait: () => Promise.resolve(),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProfilePageComponent);
    fixture.detectChanges();
  });

  it('shows the signed-in portal email separately from the employee user ID', () => {
    const profileText = fixture.nativeElement.textContent as string;

    expect(profileText).toContain('Portal login email');
    expect(profileText).toContain('portal-login@example.com');
    expect(profileText).toContain('employee-user-id');
  });

  it('updates the signed-in account password without changing its account details', async () => {
    const inputs = fixture.nativeElement.querySelectorAll(
      '.view-profile-password-form input',
    ) as NodeListOf<HTMLInputElement>;
    inputs[0].value = 'new-password';
    inputs[0].dispatchEvent(new Event('input'));
    inputs[1].value = 'new-password';
    inputs[1].dispatchEvent(new Event('input'));
    await fixture.whenStable();
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector(
      '.view-profile-save-btn',
    ) as HTMLButtonElement;
    button.click();
    await fixture.whenStable();

    expect(fetchUserDetail).toHaveBeenCalledWith(30);
    expect(updatePassword).toHaveBeenCalledWith(
      30,
      {
        name: 'Test Employee',
        email: 'portal-login@example.com',
        password: 'new-password',
        authorization: [{ job_specification_add: 1, job_specification_view: 0 }],
      },
    );
  });
});
