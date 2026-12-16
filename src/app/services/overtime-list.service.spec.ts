import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { apiUrl } from '../config/api.config';
import { OvertimeListRecord, OvertimeListService } from './overtime-list.service';

describe('OvertimeListService', () => {
  it('fetches and maps rows from the overtime-record-list endpoint', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValue(of({
      data: [
        { id: 12, employee_code: 'EMP-001', employee_name: 'Ayesha Khan', overtime_hours: 2.5 },
      ],
    }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    let records: OvertimeListRecord[] = [];

    service.fetchOvertimeList().subscribe((result) => (records = result));

    expect(http.get).toHaveBeenCalledWith(apiUrl('overtime-record-list'));
    expect(records).toEqual([{
      id: '12',
      values: { id: 12, employee_code: 'EMP-001', employee_name: 'Ayesha Khan', overtime_hours: 2.5 },
    }]);
  });

  it('fetches overtime record detail by its record id', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValue(of({
      data: { id: 1, employee_code: 'EMP-001', approved_hours: 2.5 },
    }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    let detail: OvertimeListRecord | undefined;

    service.fetchOvertimeRecordDetail(1).subscribe((result) => (detail = result));

    expect(http.get).toHaveBeenCalledWith(apiUrl('overtime-record-detail/1'));
    expect(detail).toEqual({
      id: '1',
      values: { id: 1, employee_code: 'EMP-001', approved_hours: 2.5 },
    });
  });

  it('fetches daily overtime details with the employee and date filters', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValue(of({
      data: [{ attendance_date: '2026-11-02', approved_hours: 4.033333, cpl_check: true }],
    }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    const query = {
      month: '2026-11',
      employee_code: 'Emp-00000259',
      attendance_date: '2026-11-02',
      from_date: '2026-11-01',
      to_date: '2026-11-30',
    };
    let details: Record<string, unknown>[] = [];

    service.fetchOvertimeDailyDetailList(query).subscribe((result) => (details = result));

    const requestOptions = http.get.calls.mostRecent().args[1] as { params: HttpParams };
    expect(http.get.calls.mostRecent().args[0]).toBe(apiUrl('overtime-daily-detail-list'));
    expect(requestOptions.params.toString()).toBe(
      'month=2026-11&employee_code=Emp-00000259&attendance_date=2026-11-02&from_date=2026-11-01&to_date=2026-11-30',
    );
    expect(details).toEqual([{
      attendance_date: '2026-11-02',
      approved_hours: 4.033333,
      cpl_check: true,
    }]);
  });

  it('fetches all saved daily details for a month without adding empty filters', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValue(of({ data: [] }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);

    service.fetchOvertimeDailyDetailList({ month: '2026-10' }).subscribe();

    const requestOptions = http.get.calls.mostRecent().args[1] as { params: HttpParams };
    expect(requestOptions.params.toString()).toBe('month=2026-10');
  });

  it('saves daily overtime detail fields to the dedicated endpoint', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['post']);
    http.post.and.returnValue(of({ success: true }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    const payload = {
      employee_code: 'Emp-00000259',
      attendance_date: '2026-11-02',
      cpl_check: true,
      approved_hours: 4.033333,
      approved_ordinary_hours: null,
      approved_special_hours: 4.033333,
      total_ordinary_hours: 0,
      total_special_hours: 4.033333,
      total_overtime_hours: 4.033333,
      total_special_overtime: 1008.33,
      approved_downtime_hours: 0,
      special_rate: 250,
    };

    service.saveOvertimeDailyDetail(payload).subscribe();

    expect(http.post).toHaveBeenCalledWith(apiUrl('overtime-daily-detail-save'), payload);
  });

  it('retries transient server failures when fetching overtime records', (done) => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get']);
    http.get.and.returnValues(
      throwError(() => new HttpErrorResponse({
        status: 500,
        error: "SQLSTATE[42S02]: Base table or view not found: 1146 Table 'ahcp_db_live.overtime_records' doesn't exist",
      })),
      of({ data: [{ id: 12, employee_code: 'EMP-001' }] }),
    );
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);

    service.fetchOvertimeList().subscribe({
      next: (records) => {
        expect(records).toEqual([{
          id: '12',
          values: { id: 12, employee_code: 'EMP-001' },
        }]);
        expect(http.get).toHaveBeenCalledTimes(2);
        done();
      },
      error: done.fail,
    });
  });

  it('posts an employee to the overtime endpoint', () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get', 'post']);
    http.post.and.returnValue(of({ success: true }));
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    const payload = {
      employee_code: 'EMP-001',
      employee_name: 'Ayesha Khan',
      overtime_date: '2026-10-01',
      shift_id: '1',
      total_overtime_amount: 0,
      total_down_time_hours: 0,
      total_down_time_amount: 0,
      working_hours: 8,
      hours_beyond_shift: 0,
      fixed_ot_hours: 0,
      cumulative_ot_hours: 0,
      cpl_hours_to_cash: 0,
      cpl_days_off: 0,
      shift_hours: 8,
      overtime_hours: 0,
      overtime_rate: 0,
      exceptional_ot: 0,
      flag: 1 as const,
    };

    service.postOvertimeEmployee([payload]).subscribe();

    expect(http.post).toHaveBeenCalledWith(
      apiUrl('overtime-record-add'),
      [payload],
    );
  });

  it('retries rate-limited overtime posts and surfaces API-level failures', (done) => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get', 'post']);
    http.post.and.returnValues(
      of({ status: false, message: 'Too Many Attempts' }),
      of({ status: true }),
    );
    TestBed.configureTestingModule({
      providers: [
        OvertimeListService,
        { provide: HttpClient, useValue: http },
      ],
    });
    const service = TestBed.inject(OvertimeListService);
    const payload = [{
      employee_code: 'EMP-001',
      employee_name: 'Ayesha Khan',
      overtime_date: '2026-10-01',
      shift_id: '1',
      total_overtime_amount: 0,
      total_down_time_hours: 0,
      total_down_time_amount: 0,
      working_hours: 8,
      hours_beyond_shift: 0,
      fixed_ot_hours: 0,
      cumulative_ot_hours: 0,
      cpl_hours_to_cash: 0,
      cpl_days_off: 0,
      shift_hours: 8,
      overtime_hours: 0,
      overtime_rate: 0,
      exceptional_ot: 0,
      flag: 1 as const,
    }];
    spyOn(Math, 'random').and.returnValue(0);

    service.postOvertimeEmployee(payload).subscribe({
      next: () => {
        expect(http.post).toHaveBeenCalledTimes(2);
        done();
      },
      error: done.fail,
    });
  });
});
