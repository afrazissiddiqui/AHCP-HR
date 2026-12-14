import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../../services/auth.service';
import { UserSetupService } from '../../../services/user-setup.service';
import { BaseDocumentModalComponent } from './base-document-modal';
import { OpenBaseDocumentsService, type OpenBaseDocument } from '../open-base-documents.service';

describe('BaseDocumentModalComponent', () => {
  let fixture: ComponentFixture<BaseDocumentModalComponent>;
  const purchaseOrders: OpenBaseDocument[] = [
    { number: 'PO-I', title: 'Inventory PO', docType: 'I' },
    { number: 'PO-S', title: 'Service PO', docType: 'S' },
    { number: 'PO-UNKNOWN', title: 'Unspecified PO' },
  ];
  const deliveries: OpenBaseDocument[] = [
    { number: 'DEL-001', DocNum: '1172', title: 'Delivery', status: 'O' },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BaseDocumentModalComponent],
      providers: [
        {
          provide: OpenBaseDocumentsService,
          useValue: {
            fetchDeliveries: () => of(deliveries),
            fetchPurchaseOrders: () => of(purchaseOrders),
            listOpenByType: () => [],
          },
        },
        {
          provide: AuthService,
          useValue: {
            getSessionUser: () => null,
            getSessionUserId: () => null,
          },
        },
        {
          provide: UserSetupService,
          useValue: {
            users: signal([{}]),
            fetchUsers: () => of([]),
          },
        },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('shows only inventory purchase orders in IGP', () => {
    fixture = TestBed.createComponent(BaseDocumentModalComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('gatePassModule', 'igp');
    fixture.componentRef.setInput('documentType', 'Purchase Order');
    fixture.detectChanges();

    expect(fixture.componentInstance.documents()).toEqual([purchaseOrders[0]]);
  });

  it('does not apply the IGP document type filter to other gate-pass modules', () => {
    fixture = TestBed.createComponent(BaseDocumentModalComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('gatePassModule', 'agp');
    fixture.componentRef.setInput('documentType', 'Purchase Order');
    fixture.detectChanges();

    expect(fixture.componentInstance.documents()).toEqual(purchaseOrders);
  });

  it('shows DocNum in the OGP Document no. column', () => {
    fixture = TestBed.createComponent(BaseDocumentModalComponent);
    fixture.componentRef.setInput('open', true);
    fixture.componentRef.setInput('gatePassModule', 'ogp');
    fixture.componentRef.setInput('documentType', 'Delivery');
    fixture.detectChanges();

    const documentNumberCell = fixture.nativeElement.querySelector('.gp-bdm-table tbody tr td');
    expect(documentNumberCell.textContent.trim()).toBe('1172');
  });
});
