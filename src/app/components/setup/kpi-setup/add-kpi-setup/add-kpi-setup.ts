import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AlertService } from '../../../../services/alert.service';
import { KpiSetupService } from '../../../../services/kpi-setup.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import { GatePassDepartmentService } from '../../../gate-pass/gate-pass-department.service';
import { FormDraftService } from '../../../../services/form-draft.service';

interface KpiItemForm {
  kpi: string;
  weight: string;
  weight_percentage: string;
  defination_measurement: string;
}

interface KpiSetupDraft {
  department: string;
  employmentNature: string;
  workLevel: string;
  employmentCategory: string;
  employmentStatus: string;
  designation: string;
  kpiRows: KpiItemForm[];
}

function defaultKpiRows(): KpiItemForm[] {
  return [
    {
      kpi: 'Overall Production Target Achievement',
      weight: '20',
      weight_percentage: '≥98%',
      defination_measurement: 'Achievement of monthly production plan across all production lines and grammages.',
    },
  ];
}

function isKpiSetupDraft(value: unknown): value is KpiSetupDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const draft = value as Record<string, unknown>;
  return (
    ['department', 'employmentNature', 'workLevel', 'employmentCategory', 'employmentStatus', 'designation']
      .every((field) => typeof draft[field] === 'string') &&
    Array.isArray(draft['kpiRows']) &&
    draft['kpiRows'].every((row: unknown) =>
      !!row &&
      typeof row === 'object' &&
      ['kpi', 'weight', 'weight_percentage', 'defination_measurement']
        .every((field) => typeof (row as Record<string, unknown>)[field] === 'string'),
    )
  );
}

@Component({
  selector: 'app-add-kpi-setup',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './add-kpi-setup.html',
  styleUrls: ['./add-kpi-setup.css'],
})
export class AddKpiSetupComponent implements OnInit {
  private readonly alertService = inject(AlertService);
  private readonly kpiSetupService = inject(KpiSetupService);
  private readonly departmentService = inject(GatePassDepartmentService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly router = inject(Router);

  readonly loading = signal(false);
  readonly departmentOptions = signal<string[]>([]);
  readonly departmentLoading = signal(false);
  readonly employmentNatureOptions = ['Technical', 'Non-Technical'];
  readonly employmentCategoryOptions = ['Executive', 'Non-Executive', 'Top Management'];
  readonly employmentStatusOptions = ['Permanent', 'Contractual'];
  readonly workLevelOptions = ['WL 1A', 'WL 1W', 'WL 1S', 'WL 5', 'WL 4', 'WL 3B', 'WL 3A', 'WL 2C', 'WL 2B', 'WL 2A', 'WL 1D', 'WL 1B', 'WL 1C'];
  department = 'Production';
  employmentNature = 'Technical';
  workLevel = 'WL 2A';
  employmentCategory = 'Executive';
  employmentStatus = 'Permanent';
  designation = 'Plant Manager';
  kpiRows: KpiItemForm[] = defaultKpiRows();
  draftRestored = false;
  draftSaved = false;

  ngOnInit(): void {
    const draft = this.formDraftService.loadDraft('setup:kpi:add', isKpiSetupDraft);
    if (draft) {
      Object.assign(this, draft);
      this.draftRestored = true;
      this.draftSaved = true;
    }
    this.loadDepartments();
  }

  private scheduleDraftSave(): void {
    this.formDraftService.scheduleSave('setup:kpi:add', () => ({
      department: this.department,
      employmentNature: this.employmentNature,
      workLevel: this.workLevel,
      employmentCategory: this.employmentCategory,
      employmentStatus: this.employmentStatus,
      designation: this.designation,
      kpiRows: this.kpiRows.map((row) => ({ ...row })),
    }));
    this.draftSaved = true;
  }

  @HostListener('input')
  onDraftInput(): void {
    this.scheduleDraftSave();
  }

  @HostListener('change')
  onDraftChange(): void {
    this.scheduleDraftSave();
  }

  clearSavedDraft(): void {
    this.formDraftService.clearDraft('setup:kpi:add');
    this.draftRestored = false;
    this.draftSaved = false;
  }

  async clearForm(): Promise<void> {
    if (this.loading()) {
      return;
    }

    const confirmed = await this.alertService.confirmWarning(
      'Clear KPI form?',
      'This will remove all entered KPI details and rows.',
      'Clear form',
    );
    if (!confirmed) {
      return;
    }

    this.department = 'Production';
    this.employmentNature = 'Technical';
    this.workLevel = 'WL 2A';
    this.employmentCategory = 'Executive';
    this.employmentStatus = 'Permanent';
    this.designation = 'Plant Manager';
    this.kpiRows = defaultKpiRows();
    this.formDraftService.clearDraft('setup:kpi:add');
    this.draftRestored = false;
    this.draftSaved = false;
  }

  addKpiRow(): void {
    this.kpiRows = [
      ...this.kpiRows,
      {
        kpi: '',
        weight: '',
        weight_percentage: '',
        defination_measurement: '',
      },
    ];
    this.scheduleDraftSave();
  }

  removeKpiRow(index: number): void {
    this.kpiRows = this.kpiRows.filter((_, itemIndex) => itemIndex !== index);
    this.scheduleDraftSave();
  }

  saveKpi(): void {
    const payload = {
      department: this.department,
      Employement_Nature: this.employmentNature,
      Work_Level: this.workLevel,
      Employement_Category: this.employmentCategory,
      Employement_Status: this.employmentStatus,
      Designation: this.designation,
      kpis: this.kpiRows.map((item) => ({
        kpi: item.kpi,
        weight: item.weight,
        weight_percentage: item.weight_percentage,
        defination_measurement: item.defination_measurement,
      })),
    };

    if (!payload.kpis.length || payload.kpis.some((item) => !item.kpi || !item.weight || !item.weight_percentage || !item.defination_measurement)) {
      void this.alertService.validation('Please complete all KPI fields before submitting.');
      return;
    }

    this.loading.set(true);
    this.kpiSetupService
      .createKpi(payload)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: () => {
          this.formDraftService.clearDraft('setup:kpi:add');
          void this.alertService.success('Success', 'KPI added successfully.');
          void this.router.navigate(['/setup/kpi-setup']);
        },
        error: (error: unknown) => {
          void this.alertService.error('Save Failed', formatApiErrorMessage(error, 'Could not add KPI.'));
        },
      });
  }

  cancel(): void {
    void this.router.navigate(['/setup/kpi-setup']);
  }

  private loadDepartments(): void {
    this.departmentLoading.set(true);
    this.departmentService.ensureLoaded().subscribe({
      next: (departments) => {
        const options = departments.map((department) => department.name).filter((name): name is string => !!name);
        this.departmentOptions.set(options);
        if (!this.department && options.length) {
          this.department = options[0];
        }
        this.departmentLoading.set(false);
      },
      error: () => {
        this.departmentOptions.set([]);
        this.departmentLoading.set(false);
      },
    });
  }
}
