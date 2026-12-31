import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { apiUrl } from '../../../config/api.config';
import { AlertService } from '../../../services/alert.service';

export interface TaxAllowanceRow {
  key: string;
  label: string;
  enabled: boolean;
}

interface TaxAllowanceApiRow {
  key: string;
  label?: string;
  enabled: boolean;
}

interface TaxAllowanceListResponse {
  data: TaxAllowanceApiRow[];
}

const TAX_ALLOWANCE_LIST_URL = apiUrl('tax-allowance-list');
const TAX_ALLOWANCE_TOGGLE_URL = apiUrl('tax-allowance-toggle');

export const TAX_ALLOWANCE_FIELD_DEFS: Array<{ key: string; label: string }> = [
  { key: 'basicSalary', label: 'Basic Salary' },
  { key: 'medicalAllowance', label: 'Medical Allowance' },
  { key: 'fuelAllowance', label: 'Fuel Allowance' },
  { key: 'mobileAllowance', label: 'Mobile Allowance' },
  { key: 'carAllowance', label: 'Car Allowance' },
  { key: 'otherAllowances', label: 'Other Allowances' },
  { key: 'overtime', label: 'Overtime' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'arrears', label: 'Arrears' },
  { key: 'providentFund', label: 'Provident Fund' },
  { key: 'gratuity', label: 'Gratuity' },
  { key: 'eobi', label: 'EOBI' },
  { key: 'loanInstallment', label: 'Loan Installment' },
  { key: 'otherDeductions', label: 'Other Deductions' },
  { key: 'netPayable', label: 'Net Payable' },
];

@Injectable({ providedIn: 'root' })
export class TaxAllowanceService {
  private readonly http = inject(HttpClient);
  private readonly alertService = inject(AlertService);
  private readonly rowsSignal = signal<TaxAllowanceRow[]>(
    TAX_ALLOWANCE_FIELD_DEFS.map((field) => ({
      ...field,
      enabled: false,
    })),
  );

  readonly rows = this.rowsSignal.asReadonly();
  readonly loading = signal(false);
  readonly savingKey = signal<string | null>(null);

  readonly enabledKeySet = computed(
    () => new Set(this.rowsSignal().filter((r) => r.enabled).map((r) => r.key)),
  );

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const response = await firstValueFrom(
        this.http.get<TaxAllowanceListResponse>(TAX_ALLOWANCE_LIST_URL),
      );
      if (!Array.isArray(response.data)) {
        throw new Error('The tax allowance list response is invalid.');
      }

      const labels = new Map(TAX_ALLOWANCE_FIELD_DEFS.map((field) => [field.key, field.label]));
      this.rowsSignal.set(
        response.data.map((item) => ({
          key: item.key,
          label: item.label || labels.get(item.key) || item.key,
          enabled: item.enabled,
        })),
      );
    } catch (error) {
      this.alertService.error('Unable to Load Tax Allowances', this.errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  async toggle(key: string, enabled: boolean): Promise<void> {
    if (this.savingKey()) {
      return;
    }

    const previousValue = this.rowsSignal().find((row) => row.key === key)?.enabled;
    if (previousValue === undefined) {
      return;
    }

    this.savingKey.set(key);
    this.updateEnabled(key, enabled);
    try {
      await firstValueFrom(
        this.http.post(TAX_ALLOWANCE_TOGGLE_URL, { key, enabled }),
      );
    } catch (error) {
      this.updateEnabled(key, previousValue);
      this.alertService.error('Unable to Save Tax Allowance', this.errorMessage(error));
    } finally {
      this.savingKey.set(null);
    }
  }

  private updateEnabled(key: string, enabled: boolean): void {
    this.rowsSignal.update((rows) =>
      rows.map((row) => (row.key === key ? { ...row, enabled } : row)),
    );
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Please try again.';
  }

  isEnabled(key: string): boolean {
    return this.enabledKeySet().has(key);
  }
}
