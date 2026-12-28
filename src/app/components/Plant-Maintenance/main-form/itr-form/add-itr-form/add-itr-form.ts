import { CommonModule } from '@angular/common';
import { Component, computed, HostListener, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AlertService } from '../../../../../services/alert.service';
import { FormDraftService } from '../../../../../services/form-draft.service';
import { WarehouseOption, WarehouseService } from '../../../../../services/warehouse.service';
import { formatApiErrorMessage } from '../../../../../utils/api-error.util';
import { ApplicationFormService } from '../../../../../services/application-form.service';
import { AuthService } from '../../../../../services/auth.service';
import { OitmItem } from '../../../../../constants/oitm-items';
import { OitmItemsService } from '../../../../../services/oitm-items.service';
import { getWarehouseStock } from '../../../../../utils/warehouse-stock.util';
import { hasDraftStringFields, isDraftJsonValue, isDraftRecord } from '../../../form-draft-validation';
import { MachineSearchOption } from '../../../setup-form/plant-maintenance-machine.model';
import {
  extractItrEligibleMachines,
  extractReplacementLineGroupsForMachine,
  PlantMaintenanceMasterFormService,
  PlantMaintenanceMasterRecord,
  PlantMaintenanceMasterReplacementLineGroup,
} from '../../../setup-form/plant-maintenance-master-form/plant-maintenance-master-form.service';
import {
  createEmptyItrCycleTimeComparison,
  createEmptyItrHydraulicCheckpoints,
  createEmptyItrKpiRows,
  createEmptyItrLevelParallelism,
  createEmptyItrMeasurements,
  createEmptyItrMechanicalCheckpoints,
  createEmptyItrRobotCheckpoints,
  createEmptyItrSafetyCheckpoints,
  ITR_HYDRAULIC_CHECKPOINT_DEFINITIONS,
  ITR_MECHANICAL_CHECKPOINT_DEFINITIONS,
  ITR_ROBOT_CHECKPOINT_DEFINITIONS,
  ITR_SAFETY_CHECKPOINT_DEFINITIONS,
  ItrFormRecord,
  ItrFormService,
  ItrHydraulicCheckpoint,
  ItrKpiRow,
  ItrMechanicalCheckpoint,
  ItrReplacementItem,
  ItrReplacementLineGroup,
  ItrRobotCheckpoint,
  ItrSafetyCheckpoint,
  mergeItrCheckpoints,
  mergeItrCycleTimeComparison,
  mergeItrLevelParallelism,
  mergeItrMeasurements,
} from '../itr-form.service';

@Component({
  selector: 'app-add-itr-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './add-itr-form.html',
  styleUrls: [
    '../../../../HR-Portal/payroll-master/tax-computation/tax-computation.css',
    '../../../../HR-Portal/Application-Form/create-job-requisition/create-job-requisition.css',
    '../../../setup-form/plant-maintenance-setup-form.css',
    '../../../setup-form/plant-maintenance-master-form/add-plant-maintenance-master-form/plant-maintenance-master-form-add.css',
    './add-itr-form.css',
  ],
})
export class AddItrFormComponent implements OnInit {
  private readonly itrService = inject(ItrFormService);
  private readonly plantMaintenanceMasterFormService = inject(PlantMaintenanceMasterFormService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly oitmItemsService = inject(OitmItemsService);
  private readonly alertService = inject(AlertService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly authService = inject(AuthService);
  private readonly applicationFormService = inject(ApplicationFormService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly editingRecordId = signal<string | null>(null);
  readonly isCreateMode = computed(() => !this.editingRecordId());
  readonly pageTitle = computed(() =>
    this.editingRecordId() ? 'Update ITR Form' : 'Add ITR Form',
  );

  readonly machineId = signal('');
  readonly machineName = signal('');
  readonly maintenanceType = signal('');
  readonly maintenanceFrequency = signal('');
  readonly location = signal('');
  readonly serialNo = signal('');
  readonly moldNo = signal('');
  readonly hotRunnerJobNo = signal('');
  readonly hourMeterReading = signal('');
  readonly robotSerialNo = signal('');
  readonly inspector = signal('');
  readonly inspectionDate = signal('');
  readonly postingDate = signal('');
  readonly dueDate = signal('');
  readonly docDate = signal('');
  readonly fromWarehouseCode = signal('');
  readonly toWarehouseCode = signal('');
  readonly remarks = signal('');
  readonly submitDate = signal('');
  readonly documentNo = signal('');
  readonly status = signal('');
  readonly isSaving = signal(false);
  draftRestored = false;
  draftSaved = false;
  readonly submitAttempted = signal(false);
  readonly eligibleMachines = signal<MachineSearchOption[]>([]);
  readonly replacementLineGroups = signal<ItrReplacementLineGroup[]>([]);
  readonly warehouseOptions = this.warehouseService.warehouses;
  readonly inventoryItems = signal<OitmItem[]>([]);
  readonly inventoryItemsLoading = signal(false);
  readonly inventoryItemsError = signal<string | null>(null);
  readonly fromWarehouseInput = signal('');
  readonly toWarehouseInput = signal('');
  readonly replacementWarehouseInputs = signal<Record<string, string>>({});
  readonly machineOptions = computed(() => {
    const machines = [...this.eligibleMachines()];
    const currentId = this.machineId().trim();
    const currentName = this.machineName().trim();

    if (
      currentId &&
      !machines.some((machine) => machine.machineId === currentId)
    ) {
      machines.unshift({
        machineId: currentId,
        machineName: currentName || currentId,
        defaultMachineType: '',
      });
    }

    return machines;
  });

  readonly maintenanceTypeOptions = [
    'Preventive',
    'Corrective',
    'Breakdown',
    'Pre-Cautionary',
  ] as const;

  readonly maintenanceFrequencyOptions = [
    'Daily',
    'Weekly',
    'Fortnightly',
    'Monthly',
    'Quaterly',
    'Semi-annually',
    'Anually',
  ] as const;

  readonly locationOptions = ['AHCP_Peshawar', 'AHCP_HO', 'AHCP_Faisalabad'] as const;

  private kpiRows = createEmptyItrKpiRows();
  private safetyCheckpoints = createEmptyItrSafetyCheckpoints();
  private hydraulicCheckpoints = createEmptyItrHydraulicCheckpoints();
  private mechanicalCheckpoints = createEmptyItrMechanicalCheckpoints();
  private robotCheckpoints = createEmptyItrRobotCheckpoints();
  private measurements = createEmptyItrMeasurements();
  private levelParallelism = createEmptyItrLevelParallelism();
  private cycleTimeComparison = createEmptyItrCycleTimeComparison();
  private recommendations = '';
  private performedBy = '';
  private performedByEmployeeId = '';
  private plantMaintenanceMasterRecords = signal<PlantMaintenanceMasterRecord[]>([]);
  private pendingReplacementLineGroups: ItrReplacementLineGroup[] | null = null;

  ngOnInit(): void {
    this.warehouseService.fetchWarehouses().subscribe({ error: () => {} });
    this.loadInventoryItems();

    this.plantMaintenanceMasterFormService.fetchPlantMaintenanceMasterForms().subscribe({
      next: (records) => {
        this.plantMaintenanceMasterRecords.set(records);
        this.eligibleMachines.set(extractItrEligibleMachines(records));
        this.syncReplacementLinesForMachine(this.machineId());
      },
      error: () => {
        this.eligibleMachines.set([]);
      },
    });

    this.applicationFormService.fetchEmployeeProfiles().subscribe({ error: () => {} });

    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.setPerformedByFromLogin();
      this.setInspectorFromLogin();
      this.setDefaultDates();
      const draft = this.formDraftService.loadDraft('plant-maintenance:itr:add', isItrDraft);
      if (draft) {
        this.restoreDraft(draft);
      }
      return;
    }

    this.editingRecordId.set(id);

    const cached = this.itrService.getById(id);
    if (cached) {
      this.populateFromRecord(cached);
      return;
    }

    this.itrService.fetchItrFormDetail(id).subscribe({
      next: (record) => this.populateFromRecord(record),
      error: (error: unknown) => {
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load ITR Form for edit.'),
        );
        void this.router.navigate(['/plant-maintenance/main-form/itr-form']);
      },
    });
  }

  @HostListener('input')
  onDraftInput(): void {
    this.scheduleDraftSave();
  }

  @HostListener('change')
  onDraftChange(): void {
    this.scheduleDraftSave();
  }

  private scheduleDraftSave(): void {
    if (!this.isCreateMode()) {
      return;
    }

    this.formDraftService.scheduleSave('plant-maintenance:itr:add', () => ({
      machineId: this.machineId(),
      machineName: this.machineName(),
      maintenanceType: this.maintenanceType(),
      maintenanceFrequency: this.maintenanceFrequency(),
      location: this.location(),
      serialNo: this.serialNo(),
      moldNo: this.moldNo(),
      hotRunnerJobNo: this.hotRunnerJobNo(),
      hourMeterReading: this.hourMeterReading(),
      robotSerialNo: this.robotSerialNo(),
      inspector: this.inspector(),
      inspectionDate: this.inspectionDate(),
      postingDate: this.postingDate(),
      dueDate: this.dueDate(),
      docDate: this.docDate(),
      fromWarehouseCode: this.fromWarehouseCode(),
      toWarehouseCode: this.toWarehouseCode(),
      fromWarehouseInput: this.fromWarehouseInput(),
      toWarehouseInput: this.toWarehouseInput(),
      remarks: this.remarks(),
      submitDate: this.submitDate(),
      documentNo: this.documentNo(),
      status: this.status(),
      replacementWarehouseInputs: { ...this.replacementWarehouseInputs() },
      replacementLineGroups: this.cloneReplacementLineGroups(this.replacementLineGroups()),
      kpiRows: this.cloneKpiRows(this.kpiRows),
      safetyCheckpoints: this.cloneSafetyCheckpoints(this.safetyCheckpoints),
      hydraulicCheckpoints: this.cloneHydraulicCheckpoints(this.hydraulicCheckpoints),
      mechanicalCheckpoints: this.cloneMechanicalCheckpoints(this.mechanicalCheckpoints),
      robotCheckpoints: this.cloneRobotCheckpoints(this.robotCheckpoints),
      measurements: mergeItrMeasurements(this.measurements),
      levelParallelism: mergeItrLevelParallelism(this.levelParallelism),
      cycleTimeComparison: mergeItrCycleTimeComparison(this.cycleTimeComparison),
      recommendations: this.recommendations,
      performedBy: this.performedBy,
      performedByEmployeeId: this.performedByEmployeeId,
    }));
    this.draftSaved = true;
  }

  private restoreDraft(draft: ItrDraft): void {
    this.machineId.set(draft.machineId);
    this.machineName.set(draft.machineName);
    this.maintenanceType.set(draft.maintenanceType);
    this.maintenanceFrequency.set(draft.maintenanceFrequency);
    this.location.set(draft.location);
    this.serialNo.set(draft.serialNo);
    this.moldNo.set(draft.moldNo);
    this.hotRunnerJobNo.set(draft.hotRunnerJobNo);
    this.hourMeterReading.set(draft.hourMeterReading);
    this.robotSerialNo.set(draft.robotSerialNo);
    this.inspector.set(draft.inspector);
    this.inspectionDate.set(draft.inspectionDate);
    this.postingDate.set(draft.postingDate);
    this.dueDate.set(draft.dueDate);
    this.docDate.set(draft.docDate);
    this.fromWarehouseCode.set(draft.fromWarehouseCode);
    this.toWarehouseCode.set(draft.toWarehouseCode);
    this.fromWarehouseInput.set(draft.fromWarehouseInput);
    this.toWarehouseInput.set(draft.toWarehouseInput);
    this.remarks.set(draft.remarks);
    this.submitDate.set(draft.submitDate);
    this.documentNo.set(draft.documentNo);
    this.status.set(draft.status);
    this.replacementWarehouseInputs.set({ ...draft.replacementWarehouseInputs });
    this.replacementLineGroups.set(this.cloneReplacementLineGroups(draft.replacementLineGroups));
    this.pendingReplacementLineGroups = this.cloneReplacementLineGroups(draft.replacementLineGroups);
    this.kpiRows = this.cloneKpiRows(draft.kpiRows);
    this.safetyCheckpoints = this.cloneSafetyCheckpoints(draft.safetyCheckpoints);
    this.hydraulicCheckpoints = this.cloneHydraulicCheckpoints(draft.hydraulicCheckpoints);
    this.mechanicalCheckpoints = this.cloneMechanicalCheckpoints(draft.mechanicalCheckpoints);
    this.robotCheckpoints = this.cloneRobotCheckpoints(draft.robotCheckpoints);
    this.measurements = mergeItrMeasurements(draft.measurements);
    this.levelParallelism = mergeItrLevelParallelism(draft.levelParallelism);
    this.cycleTimeComparison = mergeItrCycleTimeComparison(draft.cycleTimeComparison);
    this.recommendations = draft.recommendations;
    this.performedBy = draft.performedBy;
    this.performedByEmployeeId = draft.performedByEmployeeId;
    this.draftRestored = true;
    this.draftSaved = true;
  }

  clearSavedDraft(): void {
    this.formDraftService.clearDraft('plant-maintenance:itr:add');
    this.draftRestored = false;
    this.draftSaved = false;
  }

  async clearForm(): Promise<void> {
    if (!this.isCreateMode() || this.isSaving()) {
      return;
    }

    const confirmed = await this.alertService.confirmWarning(
      'Clear ITR form?',
      'This will remove all entered inspection, transfer, and replacement details.',
      'Clear form',
    );
    if (!confirmed) {
      return;
    }

    this.machineId.set('');
    this.machineName.set('');
    this.maintenanceType.set('');
    this.maintenanceFrequency.set('');
    this.location.set('');
    this.serialNo.set('');
    this.moldNo.set('');
    this.hotRunnerJobNo.set('');
    this.hourMeterReading.set('');
    this.robotSerialNo.set('');
    this.inspector.set('');
    this.inspectionDate.set('');
    this.postingDate.set('');
    this.dueDate.set('');
    this.docDate.set('');
    this.fromWarehouseCode.set('');
    this.toWarehouseCode.set('');
    this.fromWarehouseInput.set('');
    this.toWarehouseInput.set('');
    this.remarks.set('');
    this.submitDate.set('');
    this.documentNo.set('');
    this.status.set('');
    this.replacementWarehouseInputs.set({});
    this.replacementLineGroups.set([]);
    this.pendingReplacementLineGroups = null;
    this.kpiRows = createEmptyItrKpiRows();
    this.safetyCheckpoints = createEmptyItrSafetyCheckpoints();
    this.hydraulicCheckpoints = createEmptyItrHydraulicCheckpoints();
    this.mechanicalCheckpoints = createEmptyItrMechanicalCheckpoints();
    this.robotCheckpoints = createEmptyItrRobotCheckpoints();
    this.measurements = createEmptyItrMeasurements();
    this.levelParallelism = createEmptyItrLevelParallelism();
    this.cycleTimeComparison = createEmptyItrCycleTimeComparison();
    this.recommendations = '';
    this.setPerformedByFromLogin();
    this.submitAttempted.set(false);
    this.setDefaultDates();
    this.clearSavedDraft();
  }

  back(): void {
    void this.router.navigate(['/plant-maintenance/main-form/itr-form']);
  }

  onMachineIdChange(value: string): void {
    this.machineId.set(value);
    const machine = this.machineOptions().find((m) => m.machineId === value);
    this.machineName.set(machine?.machineName ?? '');
    this.pendingReplacementLineGroups = null;
    this.syncReplacementLinesForMachine(value);
  }

  updateReplacementQuantity(
    groupIndex: number,
    itemIndex: number,
    value: string | number | null,
  ): void {
    this.updateReplacementItemField(groupIndex, itemIndex, 'quantity', value);
  }

  updateReplacementFromWarehouseInput(
    groupIndex: number,
    itemIndex: number,
    value: string,
  ): void {
    this.setReplacementWarehouseInput(groupIndex, itemIndex, 'from', value);
  }

  updateReplacementToWarehouseInput(
    groupIndex: number,
    itemIndex: number,
    value: string,
  ): void {
    this.setReplacementWarehouseInput(groupIndex, itemIndex, 'to', value);
  }

  getReplacementItemStock(itemCode: string, warehouseCode: string): number | null {
    const normalizedCode = itemCode.trim().toLowerCase();
    if (!normalizedCode) {
      return null;
    }

    const item = this.inventoryItems().find(
      (option) => option.itemCode.trim().toLowerCase() === normalizedCode,
    );
    return item ? getWarehouseStock(item, warehouseCode) : null;
  }

  private loadInventoryItems(): void {
    this.inventoryItemsLoading.set(true);
    this.inventoryItemsError.set(null);
    this.oitmItemsService.ensureLoaded().subscribe({
      next: (items) => {
        this.inventoryItems.set(items);
        this.inventoryItemsLoading.set(false);
      },
      error: (error: unknown) => {
        this.inventoryItemsLoading.set(false);
        this.inventoryItemsError.set(
          formatApiErrorMessage(error, 'Could not load item stock information.'),
        );
      },
    });
  }

  private updateReplacementItemField(
    groupIndex: number,
    itemIndex: number,
    field: 'quantity' | 'fromWarehouseCode' | 'toWarehouseCode',
    value: string | number | null,
  ): void {
    this.replacementLineGroups.update((groups) =>
      groups.map((group, gi) => {
        if (gi !== groupIndex) {
          return group;
        }

        return {
          ...group,
          items: group.items.map((item, ii) => {
            if (ii !== itemIndex) {
              return item;
            }

            if (field === 'quantity') {
              if (value === null || value === '') {
                return { ...item, quantity: null };
              }

              const quantity =
                typeof value === 'number' ? value : Number.parseFloat(String(value));
              if (!Number.isFinite(quantity) || quantity < 0) {
                return item;
              }

              return { ...item, quantity };
            }

            return { ...item, [field]: String(value ?? '') };
          }),
        };
      }),
    );
  }

  onPostingDateChange(value: string): void {
    this.postingDate.set(value);
  }

  onDocDateChange(value: string): void {
    this.docDate.set(value);
  }

  onFromWarehouseInputChange(value: string): void {
    this.fromWarehouseInput.set(value);
    this.fromWarehouseCode.set(this.resolveWarehouseCode(value));
    this.propagateWarehousesToReplacementItems();
  }

  onToWarehouseInputChange(value: string): void {
    this.toWarehouseInput.set(value);
    this.toWarehouseCode.set(this.resolveWarehouseCode(value));
    this.propagateWarehousesToReplacementItems();
  }

  getWarehouseInputValue(type: 'from' | 'to'): string {
    const draft = type === 'from' ? this.fromWarehouseInput() : this.toWarehouseInput();
    if (draft.trim()) {
      return draft;
    }

    const code = type === 'from' ? this.fromWarehouseCode() : this.toWarehouseCode();
    return this.getWarehouseDisplayValue(code);
  }

  getReplacementWarehouseInputValue(
    groupIndex: number,
    itemIndex: number,
    type: 'from' | 'to',
    warehouseCode: string,
  ): string {
    const draft = this.replacementWarehouseInputs()[this.getReplacementWarehouseInputKey(groupIndex, itemIndex, type)];
    if (draft?.trim()) {
      return draft;
    }
    return this.getWarehouseDisplayValue(warehouseCode);
  }

  isFormWarehouseInvalid(type: 'from' | 'to'): boolean {
    if (!this.submitAttempted()) {
      return false;
    }
    const code = type === 'from' ? this.fromWarehouseCode().trim() : this.toWarehouseCode().trim();
    return !code;
  }

  isReplacementWarehouseInvalid(item: ItrReplacementItem): boolean {
    return (
      this.submitAttempted() &&
      !!(item.itemCode.trim() || item.itemName.trim()) &&
      (!item.fromWarehouseCode.trim() || !item.toWarehouseCode.trim())
    );
  }

  trackByIndex(index: number): number {
    return index;
  }

  async save(): Promise<void> {
    if (this.isSaving()) {
      return;
    }
    this.submitAttempted.set(true);

    const machineId = this.machineId().trim();
    const machineName = this.machineName().trim();
    const maintenanceType = this.maintenanceType().trim();
    const maintenanceFrequency = this.maintenanceFrequency().trim();
    const location = this.location().trim();
    const inspector = this.inspector().trim() || this.resolveInspectorName();

    if (!machineId) {
      this.alertService.validation('Please select a Machine ID.');
      return;
    }
    if (
      this.isCreateMode() &&
      !this.eligibleMachines().some((machine) => machine.machineId === machineId)
    ) {
      this.alertService.validation(
        'This machine is not eligible for ITR. Only machines with Replacement = Yes in Plant Maintenance Master Form can be used.',
      );
      return;
    }
    const postingDate = this.postingDate().trim();
    const docDate = this.docDate().trim();
    const fromWarehouseCode = this.fromWarehouseCode().trim();
    const toWarehouseCode = this.toWarehouseCode().trim();

    if (!postingDate) {
      this.alertService.validation('Please enter a Posting Date.');
      return;
    }
    if (!docDate) {
      this.alertService.validation('Please enter a Doc Date.');
      return;
    }
    if (!location) {
      this.alertService.validation('Please select a Location.');
      return;
    }

    const hasReplacementItems = this.replacementLineGroups().some((group) =>
      group.items.some((item) => item.itemCode.trim() || item.itemName.trim()),
    );
    if (hasReplacementItems && (!fromWarehouseCode || !toWarehouseCode)) {
      this.alertService.validation(
        'Please select From Warehouse and To Warehouse on the ITR Form.',
      );
      return;
    }

    const invalidReplacementQuantity = this.replacementLineGroups().some((group) =>
      group.items.some(
        (item) =>
          (item.itemCode.trim() || item.itemName.trim()) &&
          (item.quantity === null || item.quantity <= 0),
      ),
    );
    if (invalidReplacementQuantity) {
      this.alertService.validation(
        'Please enter a valid Quantity greater than 0 for each replacement item.',
      );
      return;
    }

    const invalidReplacementWarehouse = this.replacementLineGroups().some((group) =>
      group.items.some(
        (item) =>
          (item.itemCode.trim() || item.itemName.trim()) &&
          (!item.fromWarehouseCode.trim() || !item.toWarehouseCode.trim()),
      ),
    );
    if (invalidReplacementWarehouse) {
      this.alertService.validation(
        'Please select From Warehouse and To Warehouse for each replacement item.',
      );
      return;
    }

    const payload = {
      machineId,
      machineName,
      maintenanceType,
      maintenanceFrequency,
      location,
      serialNo: this.serialNo().trim(),
      moldNo: this.moldNo().trim(),
      hotRunnerJobNo: this.hotRunnerJobNo().trim(),
      hourMeterReading: this.hourMeterReading().trim(),
      robotSerialNo: this.robotSerialNo().trim(),
      inspector,
      postingDate,
      docDate,
      fromWarehouseCode,
      toWarehouseCode,
      remarks: this.remarks().trim(),
      submitDate: this.submitDate().trim(),
      documentNo: this.documentNo().trim(),
      status: this.status().trim() || 'Draft',
      kpiRows: this.cloneKpiRows(this.kpiRows),
      safetyCheckpoints: this.cloneSafetyCheckpoints(this.safetyCheckpoints),
      hydraulicCheckpoints: this.cloneHydraulicCheckpoints(this.hydraulicCheckpoints),
      mechanicalCheckpoints: this.cloneMechanicalCheckpoints(this.mechanicalCheckpoints),
      robotCheckpoints: this.cloneRobotCheckpoints(this.robotCheckpoints),
      measurements: mergeItrMeasurements(this.measurements),
      levelParallelism: mergeItrLevelParallelism(this.levelParallelism),
      replacementLineGroups: this.cloneReplacementLineGroups(this.replacementLineGroups()),
    };

    const editingId = this.editingRecordId();

    this.isSaving.set(true);

    try {
      if (editingId) {
        await firstValueFrom(this.itrService.updateItrForm(editingId, payload));
        await this.alertService.successAndWait('Success', 'ITR Form updated successfully.');
      } else {
        await firstValueFrom(this.itrService.addItrForm(payload));
        await this.alertService.successAndWait('Success', 'ITR Form submitted successfully.');
        this.formDraftService.clearDraft('plant-maintenance:itr:add');
      }

      void this.router.navigate(['/plant-maintenance/main-form/itr-form']);
    } catch (error) {
      void this.alertService.error(
        editingId ? 'Update Failed' : 'Save Failed',
        formatApiErrorMessage(
          error,
          editingId ? 'Failed to update ITR Form.' : 'Failed to submit ITR Form.',
        ),
      );
    } finally {
      this.isSaving.set(false);
    }
  }

  private populateFromRecord(record: ItrFormRecord): void {
    this.machineId.set(record.machineId);
    this.machineName.set(record.machineName);
    this.maintenanceType.set(record.maintenanceType);
    this.maintenanceFrequency.set(record.maintenanceFrequency);
    this.location.set(record.location ?? '');
    this.serialNo.set(record.serialNo);
    this.moldNo.set(record.moldNo);
    this.hotRunnerJobNo.set(record.hotRunnerJobNo);
    this.hourMeterReading.set(record.hourMeterReading);
    this.robotSerialNo.set(record.robotSerialNo);
    this.inspector.set(record.inspector);
    this.inspectionDate.set(record.inspectionDate || '');
    this.postingDate.set(record.postingDate);
    this.dueDate.set(record.dueDate);
    this.docDate.set(record.docDate);
    this.fromWarehouseCode.set(record.fromWarehouseCode);
    this.toWarehouseCode.set(record.toWarehouseCode);
    this.fromWarehouseInput.set('');
    this.toWarehouseInput.set('');
    this.replacementWarehouseInputs.set({});
    this.remarks.set(record.remarks);
    this.submitDate.set(record.submitDate);
    this.documentNo.set(record.documentNo);
    this.status.set(record.status);
    this.kpiRows = this.cloneKpiRows(record.kpiRows);
    this.safetyCheckpoints = this.cloneSafetyCheckpoints(record.safetyCheckpoints);
    this.hydraulicCheckpoints = this.cloneHydraulicCheckpoints(record.hydraulicCheckpoints);
    this.mechanicalCheckpoints = this.cloneMechanicalCheckpoints(record.mechanicalCheckpoints);
    this.robotCheckpoints = this.cloneRobotCheckpoints(record.robotCheckpoints);
    this.measurements = mergeItrMeasurements(record.measurements);
    this.levelParallelism = mergeItrLevelParallelism(record.levelParallelism);
    this.cycleTimeComparison = mergeItrCycleTimeComparison(record.cycleTimeComparison);
    this.recommendations = record.recommendations ?? '';
    this.performedBy = record.performedBy || this.resolvePerformedByLabel();
    this.performedByEmployeeId =
      record.performedByEmployeeId || this.resolvePerformedByEmployeeId();
    this.pendingReplacementLineGroups = this.cloneReplacementLineGroups(
      record.replacementLineGroups ?? [],
    );
    this.syncReplacementLinesForMachine(record.machineId);
  }

  private syncReplacementLinesForMachine(machineId: string): void {
    const trimmedMachineId = machineId.trim();
    if (!trimmedMachineId) {
      this.replacementLineGroups.set([]);
      this.replacementWarehouseInputs.set({});
      return;
    }

    const masterGroups = this.toItrReplacementLineGroups(
      extractReplacementLineGroupsForMachine(
        this.plantMaintenanceMasterRecords(),
        trimmedMachineId,
      ),
    );

    if (
      this.plantMaintenanceMasterRecords().length === 0 &&
      this.pendingReplacementLineGroups
    ) {
      return;
    }

    if (this.pendingReplacementLineGroups?.length) {
      this.replacementLineGroups.set(
        this.mergeReplacementLineGroups(masterGroups, this.pendingReplacementLineGroups),
      );
      this.replacementWarehouseInputs.set({});
      this.pendingReplacementLineGroups = null;
      return;
    }

    this.replacementLineGroups.set(masterGroups);
    this.replacementWarehouseInputs.set({});
    this.propagateWarehousesToReplacementItems();
  }

  private propagateWarehousesToReplacementItems(): void {
    const fromWarehouseCode = this.fromWarehouseCode().trim();
    const toWarehouseCode = this.toWarehouseCode().trim();
    if (!fromWarehouseCode && !toWarehouseCode) {
      return;
    }

    this.replacementLineGroups.update((groups) =>
      groups.map((group) => ({
        ...group,
        items: group.items.map((item) => ({
          ...item,
          fromWarehouseCode: fromWarehouseCode || item.fromWarehouseCode,
          toWarehouseCode: toWarehouseCode || item.toWarehouseCode,
        })),
      })),
    );
  }

  private setDefaultDates(): void {
    const today = this.formatToday();
    if (!this.postingDate()) {
      this.postingDate.set(today);
    }
    if (!this.docDate()) {
      this.docDate.set(today);
    }
  }

  private setReplacementWarehouseInput(
    groupIndex: number,
    itemIndex: number,
    type: 'from' | 'to',
    value: string,
  ): void {
    const key = this.getReplacementWarehouseInputKey(groupIndex, itemIndex, type);
    this.replacementWarehouseInputs.update((inputs) => ({ ...inputs, [key]: value }));
    const code = this.resolveWarehouseCode(value);
    this.updateReplacementItemField(
      groupIndex,
      itemIndex,
      type === 'from' ? 'fromWarehouseCode' : 'toWarehouseCode',
      code,
    );
  }

  private getReplacementWarehouseInputKey(
    groupIndex: number,
    itemIndex: number,
    type: 'from' | 'to',
  ): string {
    return `${groupIndex}:${itemIndex}:${type}`;
  }

  private getWarehouseDisplayValue(code: string): string {
    const trimmed = code.trim();
    if (!trimmed) {
      return '';
    }

    const warehouse = this.warehouseOptions().find(
      (option) => option.warehouseCode.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    return warehouse
      ? this.buildWarehouseSearchValue(warehouse)
      : trimmed;
  }

  private buildWarehouseSearchValue(warehouse: WarehouseOption): string {
    const name = warehouse.warehouseName.trim();
    const code = warehouse.warehouseCode.trim();
    return name ? `${name} (${code})` : code;
  }

  private resolveWarehouseCode(value: string): string {
    const normalizedValue = value.trim().toLowerCase();
    if (!normalizedValue) {
      return '';
    }

    const warehouse = this.warehouseOptions().find((option) => {
      const code = option.warehouseCode.trim().toLowerCase();
      const name = option.warehouseName.trim().toLowerCase();
      const display = this.buildWarehouseSearchValue(option).trim().toLowerCase();
      return (
        normalizedValue === code ||
        normalizedValue === name ||
        normalizedValue === display
      );
    });

    return warehouse?.warehouseCode.trim() ?? '';
  }

  private formatToday(): string {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private toItrReplacementLineGroups(
    groups: PlantMaintenanceMasterReplacementLineGroup[],
  ): ItrReplacementLineGroup[] {
    return groups.map((group) => ({
      lineKey: group.lineKey,
      componentName: group.componentName,
      itemsToBeInspected: group.itemsToBeInspected,
      whatToCheck: group.whatToCheck,
      items: group.items.map((item) => this.normalizeReplacementItem(item)),
    }));
  }

  private normalizeReplacementItem(
    item: Partial<ItrReplacementItem>,
  ): ItrReplacementItem {
    const formFrom = this.fromWarehouseCode().trim();
    const formTo = this.toWarehouseCode().trim();

    return {
      itemCode: item.itemCode ?? '',
      itemName: item.itemName ?? '',
      quantity: item.quantity ?? null,
      fromWarehouseCode: item.fromWarehouseCode?.trim() || formFrom,
      toWarehouseCode: item.toWarehouseCode?.trim() || formTo,
    };
  }

  private mergeReplacementLineGroups(
    masterGroups: ItrReplacementLineGroup[],
    savedGroups: ItrReplacementLineGroup[],
  ): ItrReplacementLineGroup[] {
    return masterGroups.map((group) => {
      const saved = savedGroups.find(
        (entry) =>
          entry.lineKey === group.lineKey ||
          (entry.componentName === group.componentName &&
            entry.itemsToBeInspected === group.itemsToBeInspected &&
            entry.whatToCheck === group.whatToCheck),
      );
      if (!saved) {
        return group;
      }

      return {
        ...group,
        items: group.items.map((item, index) => {
          const savedItem =
            saved.items.find(
              (entry) =>
                entry.itemCode.trim() &&
                entry.itemCode.trim() === item.itemCode.trim(),
            ) ?? saved.items[index];
          if (!savedItem) {
            return item;
          }
          return this.normalizeReplacementItem({
            ...item,
            quantity: savedItem.quantity ?? item.quantity,
            fromWarehouseCode: savedItem.fromWarehouseCode || item.fromWarehouseCode,
            toWarehouseCode: savedItem.toWarehouseCode || item.toWarehouseCode,
          });
        }),
      };
    });
  }

  private cloneReplacementLineGroups(
    groups: ItrReplacementLineGroup[],
  ): ItrReplacementLineGroup[] {
    return groups.map((group) => ({
      lineKey: group.lineKey,
      componentName: group.componentName,
      itemsToBeInspected: group.itemsToBeInspected,
      whatToCheck: group.whatToCheck,
      items: group.items.map((item) => this.normalizeReplacementItem(item)),
    }));
  }

  private cloneKpiRows(rows: ItrKpiRow[] | undefined): ItrKpiRow[] {
    const source = rows?.length ? rows : createEmptyItrKpiRows();
    return source.map((row) => ({ ...row }));
  }

  private cloneSafetyCheckpoints(
    rows: ItrSafetyCheckpoint[] | undefined,
  ): ItrSafetyCheckpoint[] {
    return mergeItrCheckpoints(rows, ITR_SAFETY_CHECKPOINT_DEFINITIONS);
  }

  private cloneHydraulicCheckpoints(
    rows: ItrHydraulicCheckpoint[] | undefined,
  ): ItrHydraulicCheckpoint[] {
    return mergeItrCheckpoints(rows, ITR_HYDRAULIC_CHECKPOINT_DEFINITIONS);
  }

  private cloneMechanicalCheckpoints(
    rows: ItrMechanicalCheckpoint[] | undefined,
  ): ItrMechanicalCheckpoint[] {
    return mergeItrCheckpoints(rows, ITR_MECHANICAL_CHECKPOINT_DEFINITIONS);
  }

  private cloneRobotCheckpoints(
    rows: ItrRobotCheckpoint[] | undefined,
  ): ItrRobotCheckpoint[] {
    return mergeItrCheckpoints(rows, ITR_ROBOT_CHECKPOINT_DEFINITIONS);
  }

  private setPerformedByFromLogin(): void {
    this.performedBy = this.resolvePerformedByLabel();
    this.performedByEmployeeId = this.resolvePerformedByEmployeeId();
  }

  private setInspectorFromLogin(): void {
    if (this.inspector().trim()) {
      return;
    }
    this.inspector.set(this.resolveInspectorName());
  }

  private resolveInspectorName(): string {
    const employeeRecord = this.applicationFormService.getSignedInUserRecord(
      this.authService.getSessionUserId(),
    );
    if (employeeRecord?.EmployeeName?.trim()) {
      return employeeRecord.EmployeeName.trim();
    }

    const sessionUser = this.authService.getSessionUser();
    return sessionUser?.name?.trim() ?? '';
  }

  private resolvePerformedByLabel(): string {
    const employeeRecord = this.applicationFormService.getSignedInUserRecord(
      this.authService.getSessionUserId(),
    );
    if (employeeRecord) {
      const name = employeeRecord.EmployeeName?.trim() ?? '';
      const employeeId = employeeRecord.EmployeeCode
        ? String(employeeRecord.EmployeeCode)
        : '';
      if (name && employeeId) {
        return `${name} / ${employeeId}`;
      }
      return name || employeeId || '—';
    }

    const sessionUser = this.authService.getSessionUser();
    if (sessionUser?.name?.trim()) {
      const idPart = sessionUser.id ? String(sessionUser.id) : '';
      return idPart
        ? `${sessionUser.name.trim()} / ${idPart}`
        : sessionUser.name.trim();
    }

    const sessionUserId = this.authService.getSessionUserId()?.trim();
    return sessionUserId || '—';
  }

  private resolvePerformedByEmployeeId(): string {
    const employeeRecord = this.applicationFormService.getSignedInUserRecord(
      this.authService.getSessionUserId(),
    );
    if (employeeRecord?.EmployeeCode) {
      return String(employeeRecord.EmployeeCode);
    }

    const sessionUser = this.authService.getSessionUser();
    return sessionUser?.id ? String(sessionUser.id) : '';
  }

}

interface ItrDraft {
  machineId: string;
  machineName: string;
  maintenanceType: string;
  maintenanceFrequency: string;
  location: string;
  serialNo: string;
  moldNo: string;
  hotRunnerJobNo: string;
  hourMeterReading: string;
  robotSerialNo: string;
  inspector: string;
  inspectionDate: string;
  postingDate: string;
  dueDate: string;
  docDate: string;
  fromWarehouseCode: string;
  toWarehouseCode: string;
  fromWarehouseInput: string;
  toWarehouseInput: string;
  remarks: string;
  submitDate: string;
  documentNo: string;
  status: string;
  replacementWarehouseInputs: Record<string, string>;
  replacementLineGroups: ItrReplacementLineGroup[];
  kpiRows: ItrKpiRow[];
  safetyCheckpoints: ItrSafetyCheckpoint[];
  hydraulicCheckpoints: ItrHydraulicCheckpoint[];
  mechanicalCheckpoints: ItrMechanicalCheckpoint[];
  robotCheckpoints: ItrRobotCheckpoint[];
  measurements: ReturnType<typeof createEmptyItrMeasurements>;
  levelParallelism: ReturnType<typeof createEmptyItrLevelParallelism>;
  cycleTimeComparison: ReturnType<typeof createEmptyItrCycleTimeComparison>;
  recommendations: string;
  performedBy: string;
  performedByEmployeeId: string;
}

function isItrDraft(value: unknown): value is ItrDraft {
  if (
    !isDraftRecord(value) ||
    !isDraftJsonValue(value) ||
    !hasDraftStringFields(value, [
      'machineId',
      'machineName',
      'maintenanceType',
      'maintenanceFrequency',
      'location',
      'serialNo',
      'moldNo',
      'hotRunnerJobNo',
      'hourMeterReading',
      'robotSerialNo',
      'inspector',
      'inspectionDate',
      'postingDate',
      'dueDate',
      'docDate',
      'fromWarehouseCode',
      'toWarehouseCode',
      'fromWarehouseInput',
      'toWarehouseInput',
      'remarks',
      'submitDate',
      'documentNo',
      'status',
      'recommendations',
      'performedBy',
      'performedByEmployeeId',
    ]) ||
    !Array.isArray(value['replacementLineGroups']) ||
    !Array.isArray(value['kpiRows']) ||
    !Array.isArray(value['safetyCheckpoints']) ||
    !Array.isArray(value['hydraulicCheckpoints']) ||
    !Array.isArray(value['mechanicalCheckpoints']) ||
    !Array.isArray(value['robotCheckpoints']) ||
    !isDraftRecord(value['replacementWarehouseInputs']) ||
    !isDraftRecord(value['measurements']) ||
    !isDraftRecord(value['levelParallelism']) ||
    !isDraftRecord(value['cycleTimeComparison'])
  ) {
    return false;
  }

  return (
    isItrReplacementGroups(value['replacementLineGroups']) &&
    isItrKpiRows(value['kpiRows']) &&
    isItrCheckpointRows(value['safetyCheckpoints']) &&
    isItrCheckpointRows(value['hydraulicCheckpoints']) &&
    isItrCheckpointRows(value['mechanicalCheckpoints']) &&
    isItrCheckpointRows(value['robotCheckpoints']) &&
    Object.values(value['replacementWarehouseInputs']).every((item) => typeof item === 'string')
  );
}

function isItrReplacementGroups(value: unknown): value is ItrReplacementLineGroup[] {
  return (
    Array.isArray(value) &&
    value.every(
      (group) =>
        isDraftRecord(group) &&
        hasDraftStringFields(group, ['lineKey', 'componentName', 'itemsToBeInspected', 'whatToCheck']) &&
        Array.isArray(group['items']) &&
        group['items'].every(
          (item) =>
            isDraftRecord(item) &&
            hasDraftStringFields(item, ['itemCode', 'itemName', 'fromWarehouseCode', 'toWarehouseCode']) &&
            isNullableFiniteNumber(item['quantity']),
        ),
    )
  );
}

function isItrKpiRows(value: unknown): value is ItrKpiRow[] {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        isDraftRecord(row) &&
        hasDraftStringFields(row, ['key', 'label', 'formulaLabel', 'notes']) &&
        isNullableFiniteNumber(row['issuesScore']) &&
        isNullableFiniteNumber(row['maxPossibleScore']),
    )
  );
}

function isItrCheckpointRows(value: unknown): value is ItrSafetyCheckpoint[] {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        isDraftRecord(row) &&
        hasDraftStringFields(row, ['key', 'checkpoint', 'evaluation', 'recommendation']),
    )
  );
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}
