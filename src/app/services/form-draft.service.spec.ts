import { AlertService } from './alert.service';
import { AuthService } from './auth.service';
import { FormDraftService } from './form-draft.service';

describe('FormDraftService', () => {
  let service: FormDraftService;
  let alertService: jasmine.SpyObj<AlertService>;

  beforeEach(() => {
    sessionStorage.clear();
    alertService = jasmine.createSpyObj<AlertService>('AlertService', ['toast']);
    const authService = {
      getSessionUserId: () => 'employee@example.com',
      getSessionUser: () => null,
    } as unknown as AuthService;
    service = new FormDraftService(authService, alertService);
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('saves and restores a typed draft for the current user', () => {
    const savedValue = { note: 'Keep this draft' };
    service.scheduleSave('sample-add-form', () => savedValue);
    service.flushDraft('sample-add-form');

    expect(service.loadDraft('sample-add-form', isSampleDraft)).toEqual(savedValue);
  });

  it('removes drafts that do not match the expected schema', () => {
    const storageKey = 'ahcp-form-draft:employee%40example.com:sample-add-form';
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({ version: 1, savedAt: Date.now(), data: { unexpected: true } }),
    );

    expect(service.loadDraft('sample-add-form', isSampleDraft)).toBeNull();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(alertService.toast).toHaveBeenCalledWith('An invalid saved form draft was removed.', 'warning');
  });
});

function isSampleDraft(value: unknown): value is { note: string } {
  return !!value && typeof value === 'object' && typeof (value as Record<string, unknown>)['note'] === 'string';
}
