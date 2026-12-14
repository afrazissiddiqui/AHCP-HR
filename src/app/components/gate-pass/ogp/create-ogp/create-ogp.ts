import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, HostListener, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, firstValueFrom } from 'rxjs';
import { AlertService } from '../../../../services/alert.service';
import { BaseDocumentModalComponent } from '../../base-document-modal/base-document-modal';
import { OpenBaseDocument } from '../../open-base-documents.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import {
  createEmptyOgpLineItem,
  OgpAddPayload,
  OgpLineItem,
  OgpRecord,
  OgpService,
} from '../ogp.service';
import { GATE_PASS_LOCATION_OPTIONS, resolveGatePassLocation } from '../../gate-pass-location.options';
import { GatePassItemMaster, GatePassItemMasterService } from '../../gate-pass-item-master.service';
import { GatePassItemSearchInputComponent } from '../../item-search-input/item-search-input';
import {
  reserveNextGatePassReferenceNo,
} from '../../gate-pass-reference.util';
import { GatePassWarehouseOption, resolveGatePassWarehouseCode } from '../../gate-pass-warehouse.options';
import {
  GatePassBusinessPartner,
  GatePassBusinessPartnerService,
} from '../../gate-pass-business-partner.service';
import { GatePassBusinessPartnerSearchInputComponent } from '../../business-partner-search-input/business-partner-search-input';
import {
  formatGatePassCnic,
  formatGatePassPhoneDigits,
} from '../../gate-pass-input-format.util';
import { GatePassDepartmentService } from '../../gate-pass-department.service';
import { ApplicationFormService } from '../../../../services/application-form.service';
import { AuthService } from '../../../../services/auth.service';
import { WarehouseService } from '../../../../services/warehouse.service';
import { FormDraftService } from '../../../../services/form-draft.service';

function emptyIfDash(value: string): string {
  return value === '—' ? '' : value;
}

function numericFieldFromDoc(value: string | undefined): string {
  const parsed = parseFloat(String(value ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) ? String(parsed) : '';
}

interface OgpDraft {
  type: string;
  documentDate: string;
  businessPartnerCode: string;
  baseDocNo: string;
  businessPartnerName: string;
  vehicleNo: string;
  fromUnit: string;
  originalDeliveryDestination: string;
  kantaSlip: string;
  department: string;
  biltyNo: string;
  store: string;
  driverName: string;
  driverCnic: string;
  driverPhone: string;
  weight: string;
  location: string;
  employee: string;
  lines: OgpLineItem[];
  remarks: string;
}

const OGP_DRAFT_STRING_FIELDS: Array<keyof Omit<OgpDraft, 'lines'>> = [
  'type',
  'documentDate',
  'businessPartnerCode',
  'baseDocNo',
  'businessPartnerName',
  'vehicleNo',
  'fromUnit',
  'originalDeliveryDestination',
  'kantaSlip',
  'department',
  'biltyNo',
  'store',
  'driverName',
  'driverCnic',
  'driverPhone',
  'weight',
  'location',
  'employee',
  'remarks',
];

function isOgpDraft(value: unknown): value is OgpDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const draft = value as Record<string, unknown>;
  return (
    OGP_DRAFT_STRING_FIELDS.every((field) => typeof draft[field] === 'string') &&
    Array.isArray(draft['lines']) &&
    draft['lines'].every((line: unknown) => {
      if (!line || typeof line !== 'object') {
        return false;
      }

      const item = line as Record<string, unknown>;
      return (
        ['itemCode', 'itemName', 'serialNumbers', 'category', 'packingCondition', 'productQuality', 'uom', 'info', 'remarks']
          .every((field) => typeof item[field] === 'string') &&
        typeof item['qty'] === 'number' &&
        typeof item['deleted'] === 'boolean'
      );
    })
  );
}

@Component({
  selector: 'app-create-ogp',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    BaseDocumentModalComponent,
    GatePassItemSearchInputComponent,
    GatePassBusinessPartnerSearchInputComponent,
  ],
  templateUrl: './create-ogp.html',
  styleUrls: [
    '../../../HR-Portal/Application-Form/create-job-requisition/create-job-requisition.css',
    '../../../HR-Portal/employee-action/probation-evaluation-form/add-probation-evaluation/add-probation-evaluation.css',
    '../../igp/create-igp/create-igp.css',
  ],
})
export class CreateOgpComponent implements OnInit {
  editingId: string | null = null;
  pageTitle = 'Add OGP';
  submitButtonLabel = 'Save OGP';
  activeSection = 'ogp-form-header-section';

  get pageSubtitle(): string {
    return this.editingId
      ? 'Update outward gate pass details, shipment lines, and document summary.'
      : 'Create a new outward gate pass with partner, logistics, and line items.';
  }

  type = 'Standalone';
  documentDate = '';
  businessPartnerCode = '';
  baseDocNo = '';
  referenceNo = 'System Generated';
  businessPartnerName = '';
  vehicleNo = '';
  fromUnit = '';
  originalDeliveryDestination = '';
  kantaSlip = '';
  department = '';
  biltyNo = '';
  store = '';
  driverName = '';
  driverCnic = '';
  driverPhone = '';
  weight = '';
  location = '';
  employee = '';
  lines: OgpLineItem[] = [];
  remarks = '';
  draftRestored = false;
  draftSaved = false;

  showBaseDocModal = false;
  loading = false;
  submitting = false;

  readonly typeOptions = ['Delivery', 'Standalone'] as const;
  readonly locationOptions = GATE_PASS_LOCATION_OPTIONS;
  warehouseOptions: GatePassWarehouseOption[] = [];
  departmentOptions: string[] = [];
  private readonly maxReferenceRetry = 3;

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly ogpService: OgpService,
    private readonly alertService: AlertService,
    private readonly itemMasterService: GatePassItemMasterService,
    private readonly businessPartnerService: GatePassBusinessPartnerService,
    private readonly departmentService: GatePassDepartmentService,
    private readonly applicationFormService: ApplicationFormService,
    private readonly authService: AuthService,
    private readonly warehouseService: WarehouseService,
    private readonly cdr: ChangeDetectorRef,
    private readonly formDraftService: FormDraftService,
  ) {
    const d = new Date();
    this.documentDate = d.toISOString().slice(0, 10);
  }

  ngOnInit(): void {
    this.loadWarehouseOptions();
    this.itemMasterService.ensureLoaded().subscribe();
    this.businessPartnerService.ensureLoaded().subscribe();
    this.departmentService.ensureLoaded().subscribe({
      next: () => {
        this.departmentOptions = this.departmentService.departmentNames();
        if (!this.editingId) {
          this.applyLoggedInUserDefaults();
        }
      },
    });

    const editId = this.route.snapshot.paramMap.get('id');
    if (!editId) {
      this.restoreDraft();
      this.assignNextReferenceNo();
      this.loadSignedInUserDetails();
      return;
    }

    this.editingId = editId;
    this.pageTitle = 'Update OGP';
    this.submitButtonLabel = 'Update OGP';
    this.loading = true;

    this.ogpService
      .fetchOutwardGatePassDetail(editId)
      .pipe(finalize(() => {
        this.loading = false;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: (record) => {
          this.populateFromRecord(record);
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load OGP for edit.'),
          );
        },
      });
  }

    private loadWarehouseOptions(): void {
      this.warehouseService.ensureLoaded().subscribe({
        next: (warehouses) => {
          this.warehouseOptions = warehouses.map((warehouse) => ({
            code: warehouse.warehouseCode,
            name: warehouse.warehouseName,
          }));
        },
        error: () => {
          this.warehouseOptions = [];
        },
      });
    }

  private assignNextReferenceNo(): void {
    // The number is allocated only when the document is submitted.
    this.referenceNo = 'System Generated';
  }

  private createDraft(): OgpDraft {
    return {
      type: this.type,
      documentDate: this.documentDate,
      businessPartnerCode: this.businessPartnerCode,
      baseDocNo: this.baseDocNo,
      businessPartnerName: this.businessPartnerName,
      vehicleNo: this.vehicleNo,
      fromUnit: this.fromUnit,
      originalDeliveryDestination: this.originalDeliveryDestination,
      kantaSlip: this.kantaSlip,
      department: this.department,
      biltyNo: this.biltyNo,
      store: this.store,
      driverName: this.driverName,
      driverCnic: this.driverCnic,
      driverPhone: this.driverPhone,
      weight: this.weight,
      location: this.location,
      employee: this.employee,
      lines: this.lines.map((line) => ({ ...line })),
      remarks: this.remarks,
    };
  }

  private restoreDraft(): void {
    const draft = this.formDraftService.loadDraft('gate-pass:ogp:add', isOgpDraft);
    if (draft) {
      Object.assign(this, draft);
      this.draftRestored = true;
      this.draftSaved = true;
    }
  }

  private persistDraft(): void {
    if (this.editingId) {
      return;
    }

    this.formDraftService.scheduleSave('gate-pass:ogp:add', () => this.createDraft());
    this.draftSaved = true;
  }

  private clearDraft(): void {
    this.formDraftService.clearDraft('gate-pass:ogp:add');
    this.draftRestored = false;
    this.draftSaved = false;
  }

  @HostListener('input')
  onDraftInput(): void {
    this.persistDraft();
  }

  @HostListener('change')
  onDraftChange(): void {
    this.persistDraft();
  }

  clearSavedDraft(): void {
    this.clearDraft();
  }

  private async ensureUniqueReferenceNo(): Promise<string> {
    try {
      const records = await firstValueFrom(this.ogpService.fetchOutwardGatePasses());
      return reserveNextGatePassReferenceNo(
        'OGP',
        records.map((record) => record.referenceNo),
      );
    } catch {
      return reserveNextGatePassReferenceNo('OGP', []);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private isReferenceDuplicateError(message: string | undefined | null): boolean {
    if (!message) {
      return false;
    }

    const text = String(message).toLowerCase();
    return (
      text.includes('duplicate') ||
      text.includes('reference number') ||
      text.includes('reference no') ||
      text.includes('already exists') ||
      text.includes('unique')
    );
  }

  private async saveNewOgp(attempt = 1): Promise<void> {
    try {
      const allocatedReferenceNo = await this.ensureUniqueReferenceNo();
      const response = await firstValueFrom(
        this.ogpService.addOutwardGatePass({
          ...this.buildPayload(),
          referenceNo: allocatedReferenceNo,
        }),
      );

      if (response?.status === false || response?.success === false) {
        if (attempt < this.maxReferenceRetry && this.isReferenceDuplicateError(response.message)) {
          await this.delay(250);
          return this.saveNewOgp(attempt + 1);
        }

        this.alertService.error('Error', response.message || 'Failed to save OGP.');
        return;
      }

      this.referenceNo = allocatedReferenceNo;
      this.clearDraft();
      this.cdr.detectChanges();
      await this.alertService.successAndWait('Success', response?.message || 'OGP record saved successfully.');
      this.ogpService.fetchOutwardGatePasses().subscribe();
      this.back();
    } catch (error: unknown) {
      const apiMessage = formatApiErrorMessage(error, 'Failed to save OGP.');
      if (attempt < this.maxReferenceRetry && this.isReferenceDuplicateError(apiMessage)) {
        await this.delay(250);
        return this.saveNewOgp(attempt + 1);
      }
      this.alertService.error('Error', apiMessage);
    } finally {
      this.submitting = false;
    }
  }

  private loadSignedInUserDetails(): void {
    if (this.editingId) {
      return;
    }

    const hasRecords = this.applicationFormService.getApplicationRecords().length > 0;
    if (hasRecords) {
      this.applyLoggedInUserDefaults();
      return;
    }

    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: () => this.applyLoggedInUserDefaults(),
      error: () => this.applyLoggedInUserDefaults(),
    });
  }

  private applyLoggedInUserDefaults(): void {
    if (this.editingId || this.department?.trim()) {
      return;
    }

    const sessionUser = this.authService.getSessionUser();
    const sessionUserId = this.authService.getSessionUserId();
    const profileRecord = this.findProfileRecordForSessionUser();

    const employeeName =
      profileRecord?.EmployeeName?.trim() ||
      profileRecord?.detail?.personalInfo?.personName?.trim() ||
      sessionUser?.name?.trim() ||
      sessionUserId?.trim() ||
      '';

    const departmentValue =
      profileRecord?.Department?.trim() ||
      profileRecord?.detail?.personalInfo?.departmentInAhcp?.trim() ||
      '';

    if (employeeName) {
      this.employee = employeeName;
    }

    if (departmentValue) {
      this.department = this.findMatchingDepartmentOption(departmentValue);
    }
  }

  private findProfileRecordForSessionUser() {
    const sessionUserId = this.authService.getSessionUserId()?.trim().toLowerCase();
    const sessionUserName = this.authService.getSessionUser()?.name?.trim().toLowerCase();

    const directMatch = this.applicationFormService.getSignedInUserRecord(this.authService.getSessionUserId());
    if (directMatch) {
      return directMatch;
    }

    return this.applicationFormService
      .getApplicationRecords()
      .find((record) => {
        const employeeName = record.EmployeeName?.trim().toLowerCase() || '';
        const detailName = record.detail?.personalInfo?.personName?.trim().toLowerCase() || '';
        const loginName = record.detail?.loginDetails?.employeeName?.trim().toLowerCase() || '';
        const employeeCode = record.EmployeeCode?.trim().toLowerCase() || '';
        const userId = record.userId?.trim().toLowerCase() || '';

        return (
          employeeName === sessionUserName ||
          detailName === sessionUserName ||
          loginName === sessionUserName ||
          employeeCode === sessionUserId ||
          userId === sessionUserId
        );
      });
  }

  private findMatchingDepartmentOption(value: string): string {
    const trimmed = value?.trim() ?? '';
    if (!trimmed) {
      return '';
    }

    const normalized = trimmed.toLowerCase();
    const directMatch = this.departmentOptions.find((option) => option.trim().toLowerCase() === normalized);
    if (directMatch) {
      return directMatch;
    }

    const partialMatch = this.departmentOptions.find(
      (option) => option.trim().toLowerCase().includes(normalized) || normalized.includes(option.trim().toLowerCase()),
    );

    return partialMatch ?? this.departmentService.resolveDepartmentName(trimmed);
  }

  get totalQty(): number {
    return this.lines
      .filter((line) => !line.deleted)
      .reduce((s, l) => s + (Number(l.qty) || 0), 0);
  }

  get isBaseDocumentDisabled(): boolean {
    return !!this.editingId || this.type === 'Standalone';
  }

  trackByIndex(index: number): number {
    return index;
  }

  addLine(): void {
    this.lines = [...this.lines, createEmptyOgpLineItem()];
    this.persistDraft();
  }

  removeLine(index: number): void {
    const line = this.lines[index];
    if (line && !line.deleted) {
      line.deleted = true;
      this.persistDraft();
    }
  }

  applyItemMaster(line: OgpLineItem, item: GatePassItemMaster): void {
    this.itemMasterService.applyToLine(line, item);
    this.persistDraft();
  }

  private hydrateLinesFromItemMaster(): void {
    this.itemMasterService.ensureLoaded().subscribe(() => {
      this.lines = this.lines.map((line) => {
        if (!line.deleted) {
          this.itemMasterService.applyCatalogDefaultsToLine(line);
        }
        return line;
      });
    });
  }

  applyBusinessPartner(partner: GatePassBusinessPartner): void {
    this.businessPartnerCode = partner.code;
    this.businessPartnerName = partner.name;
    this.persistDraft();
  }

  onDriverCnicChange(value: string): void {
    this.driverCnic = formatGatePassCnic(value);
  }

  onDriverPhoneChange(value: string): void {
    this.driverPhone = formatGatePassPhoneDigits(value);
  }

  back(): void {
    void this.router.navigateByUrl('/gate-pass/ogp');
  }

  async clearForm(): Promise<void> {
    if (this.editingId || this.loading || this.submitting) {
      return;
    }

    const confirmed = await this.alertService.confirmWarning(
      'Clear OGP form?',
      'This will remove all entered details and line items.',
      'Clear form',
    );
    if (!confirmed) {
      return;
    }

    this.type = 'Standalone';
    this.documentDate = new Date().toISOString().slice(0, 10);
    this.businessPartnerCode = '';
    this.baseDocNo = '';
    this.referenceNo = 'System Generated';
    this.businessPartnerName = '';
    this.vehicleNo = '';
    this.fromUnit = '';
    this.originalDeliveryDestination = '';
    this.kantaSlip = '';
    this.department = '';
    this.biltyNo = '';
    this.store = '';
    this.driverName = '';
    this.driverCnic = '';
    this.driverPhone = '';
    this.weight = '';
    this.location = '';
    this.employee = '';
    this.lines = [];
    this.remarks = '';
    this.showBaseDocModal = false;
    this.clearDraft();
  }

  scrollToSection(sectionId: string): void {
    this.activeSection = sectionId;
    setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  }

  onBaseDocumentTypeChange(): void {
    if (this.editingId) {
      return;
    }

    this.clearBaseDocumentDerivedFields();
  }

  clearBaseDocumentSelection(): void {
    if (this.editingId) {
      return;
    }

    this.clearBaseDocumentDerivedFields();
  }

  private clearBaseDocumentDerivedFields(): void {
    this.baseDocNo = '';
    this.businessPartnerCode = '';
    this.businessPartnerName = '';
    this.vehicleNo = '';
    this.fromUnit = '';
    this.originalDeliveryDestination = '';
    this.kantaSlip = '';
    this.biltyNo = '';
    this.store = '';
    this.driverName = '';
    this.driverCnic = '';
    this.driverPhone = '';
    this.weight = '';
    this.location = '';
    this.remarks = '';
    this.lines = [];
    this.persistDraft();
  }

  openBaseDocumentModal(): void {
    if (this.isBaseDocumentDisabled) {
      return;
    }
    if (!this.type?.trim()) {
      void this.alertService.validation('Select a document type first.');
      return;
    }
    this.showBaseDocModal = true;
  }

  onBaseDocumentPicked(doc: OpenBaseDocument): void {
    this.applyBaseDocument(doc);
  }

  private applyBaseDocument(doc: OpenBaseDocument): void {
    this.baseDocNo = doc.DocNum?.trim() || doc.docNum?.trim() || doc.number;
    if (doc.date?.trim()) {
      this.documentDate = doc.date.trim();
    }
    this.businessPartnerCode = doc.businessPartnerCode?.trim() ?? '';
    this.businessPartnerName = (doc.businessPartnerName || doc.partner || '').trim();
    this.vehicleNo = doc.vehicleNo?.trim() ?? '';
    this.fromUnit = doc.fromUnit?.trim() ?? '';
    this.originalDeliveryDestination = doc.originalDeliveryDestination?.trim() ?? '';
    this.kantaSlip = doc.kantaSlip?.trim() ?? '';
    if (doc.department?.trim()) {
      this.department = this.findMatchingDepartmentOption(doc.department);
    }
    this.biltyNo = doc.biltyNo?.trim() ?? '';
    this.store = resolveGatePassWarehouseCode(doc.store) || doc.store?.trim() || '';
    this.driverName = (doc.driverName ?? doc.transporterName)?.trim() ?? '';
    this.driverCnic = formatGatePassCnic((doc.driverCnic ?? doc.transporterCnic)?.trim() ?? '');
    this.driverPhone = formatGatePassPhoneDigits((doc.driverPhone ?? doc.transporterPhone)?.trim() ?? '');
    this.weight = numericFieldFromDoc(doc.weight);
    this.location = resolveGatePassLocation(doc.location) || doc.location?.trim() || '';
    this.remarks = doc.remarks?.trim() ?? '';
    this.lines =
      doc.lines?.map((l) => ({
        itemCode: l.itemCode,
        itemName: l.itemName,
        serialNumbers: '',
        category: l.category,
        packingCondition: l.packingCondition,
        productQuality: l.productQuality,
        uom: l.uom,
        qty: Number(l.qty) || 0,
        info: l.info ?? '',
        remarks: l.remarks ?? '',
        deleted: false,
      })) ?? [];
    this.hydrateLinesFromItemMaster();
    this.persistDraft();
  }

  submitForm(): void {
    if (this.submitting || this.loading) {
      return;
    }

    if (!this.type?.trim() || !this.documentDate?.trim() || !this.department?.trim() || !this.businessPartnerName?.trim()) {
      void this.alertService.validation('Please ensure Type, Date, Department, and Business partner name are filled.');
      return;
    }

    if (!this.lines.some((line) => !line.deleted)) {
      void this.alertService.validation('At least one line item is required.');
      return;
    }

    const payload = this.buildPayload();
    this.submitting = true;

    if (!this.editingId) {
      void this.saveNewOgp();
      return;
    }

    const request$ = this.ogpService.updateOutwardGatePass(this.editingId, payload);
    request$
      .pipe(finalize(() => {
        this.submitting = false;
      }))
      .subscribe({
        next: async (response) => {
          if (response?.status === false || response?.success === false) {
            const fallback = this.editingId ? 'Failed to update OGP.' : 'Failed to save OGP.';
            this.alertService.error('Error', response.message || fallback);
            return;
          }

          const title = this.editingId ? 'Updated' : 'Success';
          const message = this.editingId
            ? response?.message || 'OGP record updated successfully.'
            : response?.message || 'OGP record saved successfully.';
          await this.alertService.successAndWait(title, message);
          this.ogpService.fetchOutwardGatePasses().subscribe();
          this.back();
        },
        error: (error: unknown) => {
          const fallback = this.editingId ? 'Failed to update OGP.' : 'Failed to save OGP.';
          this.alertService.error('Error', formatApiErrorMessage(error, fallback));
        },
      });
  }

  private populateFromRecord(record: OgpRecord): void {
    this.type = emptyIfDash(record.type) || 'Standalone';
    this.documentDate = emptyIfDash(record.submittedDate) || this.documentDate;
    this.referenceNo = emptyIfDash(record.referenceNo);
    this.businessPartnerCode = emptyIfDash(record.businessPartnerCode);
    this.baseDocNo = emptyIfDash(record.baseDocNo);
    this.businessPartnerName = emptyIfDash(record.businessPartnerName);
    this.vehicleNo = emptyIfDash(record.vehicleNo);
    this.fromUnit = emptyIfDash(record.fromUnit);
    this.originalDeliveryDestination = emptyIfDash(record.originalDeliveryDestination);
    this.kantaSlip = emptyIfDash(record.kantaSlip);
    this.biltyNo = emptyIfDash(record.biltyNo);
    this.store = resolveGatePassWarehouseCode(emptyIfDash(record.store));
    this.driverName = emptyIfDash(record.driverName);
    this.driverCnic = formatGatePassCnic(emptyIfDash(record.driverCnic));
    this.driverPhone = formatGatePassPhoneDigits(emptyIfDash(record.driverPhone));
    this.department = emptyIfDash(record.department);
    this.weight = numericFieldFromDoc(emptyIfDash(record.weight));
    this.location = resolveGatePassLocation(emptyIfDash(record.location));
    this.employee = emptyIfDash(record.employee);
    this.remarks = emptyIfDash(record.remarks ?? '');
    this.lines = record.lines.length ? record.lines.map((line) => ({ ...line })) : [];
  }

  private buildPayload(): OgpAddPayload {
    return {
      type: this.type.trim(),
      baseDocNo: this.baseDocNo.trim(),
      documentDate: this.documentDate.trim(),
      referenceNo: this.referenceNo.trim(),
      businessPartnerCode: this.businessPartnerCode.trim(),
      businessPartnerName: this.businessPartnerName.trim(),
      vehicleNo: this.vehicleNo.trim(),
      fromUnit: this.fromUnit.trim(),
      originalDeliveryDestination: this.originalDeliveryDestination.trim(),
      kantaSlip: this.kantaSlip.trim(),
      biltyNo: this.biltyNo.trim(),
      store: this.store.trim(),
      driverName: this.driverName.trim(),
      driverCnic: this.driverCnic.trim(),
      driverPhone: this.driverPhone.trim(),
      department: this.department.trim(),
      weight: String(this.weight ?? '').trim(),
      location: this.location,
      employee: this.employee.trim(),
      remarks: this.remarks.trim(),
      lines: this.lines
        .filter((line) => !line.deleted)
        .map((line) => ({
          itemCode: line.itemCode.trim(),
          itemName: line.itemName.trim(),
          category: line.category.trim(),
          packingCondition: line.packingCondition.trim(),
          productQuality: line.productQuality.trim(),
          uom: line.uom.trim(),
          qty: Number(line.qty) || 0,
          info: line.info.trim(),
          remarks: line.remarks.trim(),
        })),
      totalQty: this.totalQty,
    };
  }
}
