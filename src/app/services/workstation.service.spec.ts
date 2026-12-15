import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WorkstationService } from './workstation.service';

describe('WorkstationService', () => {
  let service: WorkstationService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [WorkstationService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(WorkstationService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('includes the zero-working-hours checkbox flag when updating a workstation', () => {
    service.updateWorkstation({
      id: 26,
      name: 'AHCP_Peshawar',
      office_in_time: '14:30',
      office_out_time: '21:30',
      in_grace_minutes: 0,
      out_grace_minutes: 0,
      shift: 'ABC',
      description: 'ABC',
      status: 'Active',
      working_hours: 0,
      working_hours_checkbox: 1,
    }).subscribe();

    const request = httpMock.expectOne((req) => req.url.includes('workstation-update/26'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(jasmine.objectContaining({
      working_hours: 0,
      working_hours_checkbox: 1,
    }));

    request.flush({ status: true });
  });

  it('sends required working-hours fields when the checkbox is unchecked', () => {
    service.updateWorkstation({
      id: 26,
      name: 'AHCP_Peshawar',
      office_in_time: '14:30',
      office_out_time: '21:30',
      in_grace_minutes: 0,
      out_grace_minutes: 0,
      shift: 'ABC',
      description: 'ABC',
      status: 'Active',
      working_hours: 0,
      working_hours_checkbox: 0,
    }).subscribe();

    const request = httpMock.expectOne((req) => req.url.includes('workstation-update/26'));
    expect(request.request.body).toEqual(jasmine.objectContaining({
      working_hours: 0,
      working_hours_checkbox: 0,
    }));

    request.flush({ status: true });
  });
});
