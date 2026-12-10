import { describe, expect, it } from 'vitest';
import { getGatePassDefaultRoute } from '../components/gate-pass/gate-pass-access.util';
import {
  AUTHORIZATION_MODULE_DEFINITIONS,
  authorizationToApiPayload,
  buildAuthorizationTemplate,
  isPermissionGranted,
  permissionKey,
} from './user-authorization.util';

describe('user authorization template', () => {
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

  it('redirects AGP-only users to the AGP route instead of IGP', () => {
    const can = (moduleSlug: string, action: string) => moduleSlug === 'agp_form' && action === 'list';

    expect(getGatePassDefaultRoute(can)).toBe('/gate-pass/agp');
  });
});
