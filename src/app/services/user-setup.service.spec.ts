import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { UserSetupService } from './user-setup.service';

describe('UserSetupService', () => {
  let service: UserSetupService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [UserSetupService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(UserSetupService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('serializes the user setup payload in the API shape', () => {
    service.addUser({
      name: 'Test-user',
      email: 'testuser@gmail.com',
      password: '123456',
      branch: [1, 2, 3],
      employee_code: 'Emp-00000061',
      department: 2,
      authorization: [{
        user_setup_form_add: 1,
        user_setup_form_view: 1,
        user_setup_form_list: 1,
        user_setup_form_delete: 1,
        user_setup_form_update: 1,
      }],
    }).subscribe();

    const req = httpMock.expectOne((request) => request.url.includes('user-add'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      name: 'Test-user',
      email: 'testuser@gmail.com',
      password: '123456',
      branch: [1, 2, 3],
      employee_code: 'Emp-00000061',
      department: 2,
      authorization: [
        jasmine.objectContaining({
          user_setup_form_add: 1,
          user_setup_form_view: 1,
          user_setup_form_list: 1,
          user_setup_form_delete: 1,
          user_setup_form_update: 1,
        }),
      ],
    });

    req.flush({ success: true });
  });

  it('omits a blank password when updating a user', () => {
    service.updateUser(61, {
      name: 'Test-user',
      email: 'testuser@gmail.com',
      department: 2,
      branch: [1],
      employee_code: 'Emp-00000061',
      authorization: [{
        user_setup_form_add: 1,
        user_setup_form_view: 1,
        user_setup_form_list: 1,
        user_setup_form_delete: 1,
        user_setup_form_update: 1,
      }],
    }).subscribe();

    const req = httpMock.expectOne((request) => request.url.includes('user-update/61'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body['password']).toBeUndefined();

    req.flush({ success: true });
  });

  it('sends a null employee code when creating a user without one', () => {
    service.addUser({
      name: 'Test-user',
      email: 'testuser@gmail.com',
      password: '123456',
      employee_code: null,
      authorization: [],
    }).subscribe();

    const req = httpMock.expectOne((request) => request.url.includes('user-add'));
    expect(req.request.body['employee_code']).toBeNull();

    req.flush({ success: true });
  });

  it('omits an unspecified employee code when updating a user', () => {
    service.updateUser(61, {
      name: 'Test-user',
      email: 'testuser@gmail.com',
      password: '123456',
      authorization: [],
    }).subscribe();

    const req = httpMock.expectOne((request) => request.url.includes('user-update/61'));
    expect(req.request.body['employee_code']).toBeUndefined();

    req.flush({ success: true });
  });

  it('sends a null employee code when updating a user without one', () => {
    service.updateUser(61, {
      name: 'Test-user',
      email: 'testuser@gmail.com',
      employee_code: null,
      authorization: [],
    }).subscribe();

    const req = httpMock.expectOne((request) => request.url.includes('user-update/61'));
    expect(req.request.body['employee_code']).toBeNull();

    req.flush({ success: true });
  });
});
