import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { apiUrl } from '../config/api.config';
import { OitmItemsService } from './oitm-items.service';

describe('OitmItemsService', () => {
  let service: OitmItemsService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [OitmItemsService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(OitmItemsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('maps the OnHand value from the item API response without losing precision', () => {
    let onHand: string | number | undefined;
    service.ensureLoaded().subscribe((items) => (onHand = items[0]?.onHand));

    httpMock.expectOne(apiUrl('items')).flush([
      { ItemCode: 'ITEM-001', ItemName: 'Test item', OnHand: '552208.567000' },
    ]);

    expect(onHand).toBe('552208.567000');
  });
});
