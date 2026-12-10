import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApplicationFormRecord } from '../../services/application-form.service';
import { AlertService } from '../../services/alert.service';
import { ApplicationFormService } from '../../services/application-form.service';
import { AuthService } from '../../services/auth.service';
import { UserSetupService } from '../../services/user-setup.service';
import { formatApiErrorMessage, formatSapApiFailureMessage } from '../../utils/api-error.util';
import { finalize, map, switchMap } from 'rxjs';

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './profile-page.html',
  styleUrls: [
    '../HR-Portal/Application-Form/create-job-requisition/create-job-requisition.css',
    './profile-page.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePageComponent {
  protected readonly newPassword = signal('');
  protected readonly confirmPassword = signal('');
  protected readonly isUpdatingPassword = signal(false);

  protected readonly profileRecord = computed(() =>
    this.applicationFormService.getSignedInUserRecord(
      this.authService.getSessionUserId(),
      this.authService.getSessionUser()?.name ?? null,
    )
  );

  protected readonly portalLoginEmail = computed(
    () => this.authService.getSessionUser()?.email?.trim() || '—',
  );

  protected readonly displaySalary = computed(() => {
    const record = this.profileRecord();
    if (!record?.detail) {
      return '—';
    }
    const basicSalary = record.detail.remuneration?.basicSalary?.trim();
    if (basicSalary) {
      return `PKR ${basicSalary}`;
    }
    const lastExp = record.detail.pastExperience.at(-1);
    if (lastExp?.lastSalary?.trim()) {
      return `PKR ${lastExp.lastSalary}`;
    }
    return '—';
  });

  protected readonly avatarInitials = computed(() => {
    const name = this.profileRecord()?.EmployeeName?.trim() ?? '';
    if (!name) {
      return 'UI';
    }
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  });

  constructor(
    private readonly router: Router,
    private readonly applicationFormService: ApplicationFormService,
    private readonly authService: AuthService,
    private readonly alertService: AlertService,
    private readonly userSetupService: UserSetupService,
  ) {}

  protected back(): void {
    void this.router.navigateByUrl('/dashboard');
  }

  protected field(record: ApplicationFormRecord | undefined, getter: (r: ApplicationFormRecord) => string): string {
    if (!record) {
      return '—';
    }
    const value = getter(record).trim();
    return value || '—';
  }

  protected loginField(
    record: ApplicationFormRecord | undefined,
    key: 'userId' | 'employeeName' | 'employeeCode' | 'password'
  ): string {
    const value = record?.detail?.loginDetails[key];
    if (key === 'password') {
      return value ? '••••••••' : '—';
    }
    return (value ?? '').toString().trim() || '—';
  }

  protected changePassword(): void {
    const next = this.newPassword();
    const confirm = this.confirmPassword();
    const sessionUser = this.authService.getSessionUser();

    if (!sessionUser?.id || !sessionUser.email) {
      void this.alertService.validation('Sign in to change your password.');
      return;
    }
    if (next.length < 6) {
      void this.alertService.validation('Password must be at least 6 characters.');
      return;
    }
    if (next !== confirm) {
      void this.alertService.validation('New password and confirmation do not match.');
      return;
    }

    this.isUpdatingPassword.set(true);
    this.userSetupService
      .fetchUserDetail(sessionUser.id)
      .pipe(
        switchMap((user) => {
          const name = this.userField(user, 'name', 'Name') || sessionUser.name;
          const email = this.userField(user, 'email', 'Email') || sessionUser.email;
          const authorization = this.authorizationModules(
            user['authorization'] ?? user['Authorization'],
          );

          if (!name.trim() || !email.trim()) {
            throw new Error('Could not load the current account details and permissions.');
          }

          return this.userSetupService.updatePassword(sessionUser.id, {
            name,
            email,
            password: next,
            authorization,
          });
        }),
        map((response) => {
          if (
            response &&
            typeof response === 'object' &&
            'status' in response &&
            response.status === false
          ) {
            throw new Error(formatSapApiFailureMessage(response, 'Could not update your password.'));
          }
          return response;
        }),
        finalize(() => this.isUpdatingPassword.set(false)),
      )
      .subscribe({
        next: () => {
          this.newPassword.set('');
          this.confirmPassword.set('');
          void this.alertService.successAndWait(
            'Password updated',
            'Your password has been changed successfully.',
          );
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Password update failed',
            formatApiErrorMessage(error, 'Could not update your password. Please try again.'),
          );
        },
      });
  }

  private userField(user: Record<string, unknown>, ...keys: string[]): string {
    for (const key of keys) {
      const value = user[key];
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }
    return '';
  }

  private authorizationModules(value: unknown): Record<string, unknown>[] {
    let authorization = value;
    if (typeof authorization === 'string') {
      try {
        authorization = JSON.parse(authorization) as unknown;
      } catch {
        throw new Error('Could not load the current account permissions.');
      }
    }

    if (
      !Array.isArray(authorization) ||
      !authorization.every(
        (module: unknown): module is Record<string, unknown> =>
          !!module && typeof module === 'object' && !Array.isArray(module),
      )
    ) {
      throw new Error('Could not load the current account permissions.');
    }

    return authorization;
  }
}
