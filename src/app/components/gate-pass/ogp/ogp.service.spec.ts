import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AuthService } from '../../../services/auth.service';
import { OgpService } from './ogp.service';

describe('OgpService', () => {
  let service: OgpService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        OgpService,
        { provide: AuthService, useValue: { getSessionUser: () => ({ is_admin: true }) } },
      ],
    });

    service = TestBed.inject(OgpService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calculates the detail total from line quantities when the API total is stale', (done) => {
    service.fetchOutwardGatePassDetail(1).subscribe({
      next: (record) => {
        expect(record.totalQty).toBe(96);
        done();
      },
      error: done.fail,
    });

    const request = httpMock.expectOne((req) => req.url.includes('outward-gate-pass-detail'));
    request.flush({
      Id: 1,
      totalQty: 999,
      lines: [
        { itemCode: 'FG-1', qty: 32 },
        { itemCode: 'FG-2', qty: 64 },
        { itemCode: 'FG-3', qty: 10, deleted: true },
      ],
    });
  });

  it('uses the API total when the response has no line details', (done) => {
    service.fetchOutwardGatePassDetail(2).subscribe({
      next: (record) => {
        expect(record.totalQty).toBe(96);
        done();
      },
      error: done.fail,
    });

    const request = httpMock.expectOne((req) => req.url.includes('outward-gate-pass-detail'));
    request.flush({ Id: 2, totalQty: 96 });
  });
});
