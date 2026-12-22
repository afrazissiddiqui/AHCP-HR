import { describe, expect, it } from 'vitest';
import { getGatePassDefaultRoute } from '../components/gate-pass/gate-pass-access.util';
import {
  AUTHORIZATION_MODULE_DEFINITIONS,
  authorizationToApiObject,
  authorizationToApiPayload,
  buildAuthorizationTemplate,
  isPermissionGranted,
  permissionKey,
} from './user-authorization.util';

describe('user authorization template', () => {
  it('includes the dashboard Add Holiday permission with its standalone API key', () => {
    const authorization = buildAuthorizationTemplate([{ add_holiday: 1 }]);

    expect(permissionKey('dashboard', 'add_holiday')).toBe('add_holiday');
    expect(isPermissionGranted(authorization, 'dashboard', 'add_holiday')).toBe(true);
    expect(authorizationToApiPayload(authorization).some((module) => module['add_holiday'] === 1)).toBe(true);
    expect(authorizationToApiObject(authorization)).toHaveProperty('add_holiday', 1);
    expect(authorizationToApiObject(buildAuthorizationTemplate())).toHaveProperty('add_holiday', 0);
  });

  it('keeps KPI and ITR setup permissions available for the user setup form', () => {
    const template = buildAuthorizationTemplate([
      { ITR_Setup_Form_add: 1, KPI_Setup_form_list: 0 },
    ]);

    const itrModule = template.find((module) => Object.prototype.hasOwnProperty.call(module, permissionKey('itr_setup_form', 'add')));
    const kpiModule = template.find((module) => Object.prototype.hasOwnProperty.call(module, permissionKey('kpi_setup_form', 'list')));

    expect(itrModule?.[permissionKey('itr_setup_form', 'add')]).toBe(1);
    expect(kpiModule?.[permissionKey('kpi_setup_form', 'list')]).toBe(0);
    expect(permissionKey('kpi_setup_form', 'add')).toBe('ITR_Setup_Form_add');
  });

  it('resolves permissions for the new setup modules', () => {
    const template = buildAuthorizationTemplate([
      { KPI_Setup_form_list: 1 },
    ]);

    expect(isPermissionGranted(template, 'kpi_setup_form', 'list')).toBe(true);
    expect(isPermissionGranted(template, 'itr_setup_form', 'add')).toBe(false);
  });

  it('treats API 0 as denied and API 1 as granted, preserving values when saving', () => {
    const template = buildAuthorizationTemplate([
      {
        job_specification_add: 1,
        job_specification_view: 0,
        job_specification_list: 0,
        job_specification_delete: 0,
      },
      {
        application_form_add: 0,
        application_form_view: 0,
        application_form_list: 0,
        application_form_delete: 0,
      },
    ]);

    expect(isPermissionGranted(template, 'job_specification', 'add')).toBe(true);
    expect(isPermissionGranted(template, 'job_specification', 'view')).toBe(false);
    expect(isPermissionGranted(template, 'job_specification', 'list')).toBe(false);
    expect(isPermissionGranted(template, 'job_specification', 'delete')).toBe(false);
    expect(isPermissionGranted(template, 'application_form', 'add')).toBe(false);
    expect(isPermissionGranted(template, 'application_form', 'view')).toBe(false);
    expect(isPermissionGranted(template, 'application_form', 'list')).toBe(false);
    expect(isPermissionGranted(template, 'application_form', 'delete')).toBe(false);

    const payload = authorizationToApiPayload(template);
    const jobSpecification = payload.find((module) => 'job_specification_add' in module);
    const applicationForm = payload.find((module) => 'application_form_add' in module);
    expect(jobSpecification?.['job_specification_add']).toBe(1);
    expect(jobSpecification?.['job_specification_view']).toBe(0);
    expect(applicationForm?.['application_form_add']).toBe(0);
    expect(applicationForm?.['application_form_delete']).toBe(0);
  });

  it('grants only permission value 1 and denies every other authorization value', () => {
    const template = buildAuthorizationTemplate([
      {
        job_specification_add: '1',
        job_specification_view: '0',
        job_specification_list: 'true',
        job_specification_delete: 2,
      },
    ]);

    expect(isPermissionGranted(template, 'job_specification', 'add')).toBe(true);
    expect(isPermissionGranted(template, 'job_specification', 'view')).toBe(false);
    expect(isPermissionGranted(template, 'job_specification', 'list')).toBe(false);
    expect(isPermissionGranted(template, 'job_specification', 'delete')).toBe(false);
  });

  it('includes employee shift allocation and roster in user authorization', () => {
    expect(AUTHORIZATION_MODULE_DEFINITIONS.find((module) => module.slug === 'master_form')?.name)
      .toBe('Employee Shift Allocation Form');
    expect(AUTHORIZATION_MODULE_DEFINITIONS.some((module) => module.slug === 'employee_roster_form'))
      .toBe(true);

    const template = buildAuthorizationTemplate([]);
    expect(isPermissionGranted(template, 'employee_roster_form', 'list')).toBe(false);
  });

  it('includes separate list, view, export, and resolve permissions for system logs', () => {
    const authorization = buildAuthorizationTemplate([{
      system_logs_audit_list: 1,
      system_logs_audit_view: 1,
      system_logs_audit_export: 0,
      system_logs_system_resolve: 1,
    }]);

    expect(isPermissionGranted(authorization, 'system_logs_audit', 'list')).toBe(true);
    expect(isPermissionGranted(authorization, 'system_logs_audit', 'view')).toBe(true);
    expect(isPermissionGranted(authorization, 'system_logs_audit', 'export')).toBe(false);
    expect(isPermissionGranted(authorization, 'system_logs_system', 'resolve')).toBe(true);
    expect(authorizationToApiObject(authorization)).toHaveProperty('system_logs_system_resolve', 1);
  });

  it('includes all listed forms and preserves selected custom activity permissions', () => {
    const template = buildAuthorizationTemplate([
      {
        configuration_form_add: 1,
        sample_inspection_request_list: 1,
        preform_test_summary_report_activity_general_appearance: 1,
        preform_test_summary_report_activity_neck_dimension: 1,
        preform_test_summary_report_activity_dimension: 1,
        preform_test_summary_report_activity_concentricity: 1,
      },
    ]);
    const authorization = authorizationToApiObject(template);

    for (const key of [
      'configuration_form_add',
      'approval_matrix_add',
      'warehouse_setup_add',
      'sample_inspection_request_add',
      'incoming_inspection_add',
      'defective_material_add',
      'lot_number_checking_add',
      'online_preform_inspection_add',
      'non_conforming_product_add',
      'blowing_summary_add',
      'preform_test_summary_report_add',
      'weight_add',
      'certificate_of_compliance_add',
      'sales_return_inspection_add',
    ]) {
      expect(authorization).toHaveProperty(key);
    }

    expect(authorization['configuration_form_add']).toBe(1);
    expect(authorization['sample_inspection_request_list']).toBe(1);
    expect(authorization['preform_test_summary_report_activity_general_appearance']).toBe(1);
    expect(authorization['preform_test_summary_report_activity_neck_dimension']).toBe(1);
    expect(authorization['preform_test_summary_report_activity_dimension']).toBe(1);
    expect(authorization['preform_test_summary_report_activity_concentricity']).toBe(1);
    expect(authorization['approval_matrix_add']).toBe(0);
  });

  it('redirects AGP-only users to the AGP route instead of IGP', () => {
    const can = (moduleSlug: string, action: string) => moduleSlug === 'agp_form' && action === 'list';

    expect(getGatePassDefaultRoute(can)).toBe('/gate-pass/agp');
  });
});
