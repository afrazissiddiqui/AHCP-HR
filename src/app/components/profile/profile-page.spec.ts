import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AlertService } from '../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../services/application-form.service';
import { AuthService } from '../../services/auth.service';
import { ProfilePageComponent } from './profile-page';

describe('ProfilePageComponent', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;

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
        loginDetails: { userId: 'employee-user-id' },
      },
    } as ApplicationFormRecord;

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
            updateLoginPassword: () => true,
          },
        },
        {
          provide: AuthService,
          useValue: {
            getSessionUserId: () => 'employee@example.com',
            getSessionUser: () => ({ email: 'portal-login@example.com', name: 'Test Employee' }),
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
});
