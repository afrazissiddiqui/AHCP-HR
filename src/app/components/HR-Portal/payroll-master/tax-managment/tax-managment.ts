import { CommonModule } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { AlertService } from '../../../../services/alert.service';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { PayrollMasterLayoutService } from '../payroll-master-layout.service';
import { TaxAllowanceRow, TaxAllowanceService } from '../tax-allowance.service';

@Component({
  selector: 'app-tax-managment',
  standalone: true,
  imports: [CommonModule, PageToolbarComponent],
  templateUrl: './tax-managment.html',
  styleUrl: './tax-managment.css',
})
export class TaxManagmentComponent implements OnInit {
  private readonly alertService = inject(AlertService);
  private readonly layout = inject(PayrollMasterLayoutService);
  protected readonly taxAllowance = inject(TaxAllowanceService);

  ngOnInit(): void {
    void this.taxAllowance.load();
  }

  toggleSidebar(): void {
    this.layout.toggleSidebar();
  }

  async onCheckboxChange(row: TaxAllowanceRow, event: Event): Promise<void> {
    const checkbox = event.target as HTMLInputElement;
    const intendedValue = checkbox.checked;

    checkbox.checked = row.enabled;

    const action = intendedValue ? 'enable' : 'disable';
    const result = await this.alertService.confirm(
      `${intendedValue ? 'Enable' : 'Disable'} field?`,
      `Are you sure you want to ${action} "${row.label}"?`,
    );

    if (result.isConfirmed) {
      await this.taxAllowance.toggle(row.key, intendedValue);
    }
  }
}
