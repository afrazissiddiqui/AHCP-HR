import { Routes } from '@angular/router';
import { Delivery } from './delivery/delivery';
import { AddDelivery } from './delivery/add-delivery/add-delivery';
import { GoodIssue } from './good-issue/good-issue';
import { AddGoodIssue } from './good-issue/add-good-issue/add-good-issue';
import { GoodReceipt } from './good-receipt/good-receipt';
import { AddGoodReceipt } from './good-receipt/add-good-receipt/add-good-receipt';
import { InventoryTransfer } from './inventory-transfer/inventory-transfer';
import { AddInventoryTransfer } from './inventory-transfer/add-inventory-transfer/add-inventory-transfer';
import { InventoryTransferRequest } from './inventory-transfer-request/inventory-transfer-request';
import { AddInventoryTransferRequest } from './inventory-transfer-request/add-inventory-transfer-request/add-inventory-transfer-request';
import { MiscellaneousPageComponent } from './miscellaneous-page';
import { MiscellaneousShellComponent } from './miscellaneous-shell';
import { ReceiptFromProduction } from './receipt-from-production/receipt-from-production';
import { AddReceiptFromProduction } from './receipt-from-production/add-receipt-from-production/add-receipt-from-production';
import { IssueFromProductionListComponent } from '../setup/issue-from-production-list/issue-from-production-list';
import { PurchaseOrderListComponent } from '../setup/purchase-order-list/purchase-order-list';
import { CrushedRisenConsumptionComponent } from '../setup/crushed-risen-consumption/crushed-risen-consumption';
import { CrushedRisenConsumptionListComponent } from '../setup/crushed-risen-consumption-list/crushed-risen-consumption-list';
import { CrushedRisenSavingComponent } from '../setup/crushed-risen-saving/crushed-risen-saving';
import { CrushedRisenSavingListComponent } from '../setup/crushed-risen-saving-list/crushed-risen-saving-list';
import { requireAccess, requirePermission } from '../../guards/permission.guard';

export const miscellaneousRoutes: Routes = [
  {
    path: 'miscellaneous',
    component: MiscellaneousShellComponent,
    canActivate: [
      requireAccess(
        {
          anyOf: [
            { moduleSlug: 'good_receipt_note_form', action: 'list' },
            { moduleSlug: 'good_receipt_note_form', action: 'add' },
            { moduleSlug: 'good_receipt_note_form', action: 'update' },
            { moduleSlug: 'good_issue_form', action: 'list' },
            { moduleSlug: 'good_issue_form', action: 'add' },
            { moduleSlug: 'good_issue_form', action: 'update' },
            { moduleSlug: 'delivery_form', action: 'list' },
            { moduleSlug: 'delivery_form', action: 'add' },
            { moduleSlug: 'delivery_form', action: 'update' },
            { moduleSlug: 'inventory_transfer_form', action: 'list' },
            { moduleSlug: 'inventory_transfer_form', action: 'add' },
            { moduleSlug: 'inventory_transfer_form', action: 'update' },
            { moduleSlug: 'inventory_transfer_request_form', action: 'list' },
            { moduleSlug: 'inventory_transfer_request_form', action: 'add' },
            { moduleSlug: 'inventory_transfer_request_form', action: 'update' },
            { moduleSlug: 'receipt_from_production_form', action: 'list' },
            { moduleSlug: 'receipt_from_production_form', action: 'add' },
            { moduleSlug: 'receipt_from_production_form', action: 'update' },
            { moduleSlug: 'issue_from_production_form', action: 'list' },
            { moduleSlug: 'issue_from_production_form', action: 'add' },
            { moduleSlug: 'issue_from_production_form', action: 'update' },
            { moduleSlug: 'purchase_request_form', action: 'list' },
            { moduleSlug: 'purchase_request_form', action: 'add' },
            { moduleSlug: 'purchase_request_form', action: 'update' },
          ],
        },
        'purchase_request_form',
        'list',
      ),
    ],
    children: [
      {
        path: '',
        component: MiscellaneousPageComponent,
        data: { title: 'SAP Form' },
      },
      {
        path: 'good-receipt-note',
        component: GoodReceipt,
        canActivate: [requirePermission('good_receipt_note_form', 'list')],
        data: { title: 'Good Receipt' },
      },
      {
        path: 'good-receipt-note/create',
        component: AddGoodReceipt,
        canActivate: [requirePermission('good_receipt_note_form', 'add')],
        data: { title: 'Add Good Receipt' },
      },
      {
        path: 'good-receipt-note/edit/:id',
        component: AddGoodReceipt,
        canActivate: [requirePermission('good_receipt_note_form', 'update')],
        data: { title: 'Edit Good Receipt' },
      },
      {
        path: 'receipt-from-production',
        component: ReceiptFromProduction,
        canActivate: [requirePermission('receipt_from_production_form', 'list')],
        data: { title: 'Receipt from production' },
      },
      {
        path: 'issue-from-production',
        component: IssueFromProductionListComponent,
        canActivate: [requirePermission('issue_from_production_form', 'list')],
        data: { title: 'Issue For Production' },
      },
      {
        path: 'purchase-request',
        component: PurchaseOrderListComponent,
        canActivate: [requirePermission('purchase_request_form', 'list')],
        data: { title: 'Purchase Request' },
      },
      {
        path: 'crushed-risen-consumption',
        component: CrushedRisenConsumptionListComponent,
        canActivate: [requirePermission('purchase_request_form', 'list')],
        data: { title: 'Crushed Risen Consumption List' },
      },
      {
        path: 'crushed-risen-consumption/create',
        component: CrushedRisenConsumptionComponent,
        canActivate: [requirePermission('purchase_request_form', 'add')],
        data: { title: 'Crushed Risen Consumption' },
      },
      {
        path: 'crushed-risen-consumption/edit/:id',
        component: CrushedRisenConsumptionComponent,
        canActivate: [requirePermission('purchase_request_form', 'update')],
        data: { title: 'Update Crushed Risen Consumption' },
      },
      {
        path: 'crushed-risen-saving',
        component: CrushedRisenSavingListComponent,
        canActivate: [requirePermission('purchase_request_form', 'list')],
        data: { title: 'Crushed Risen Saving List' },
      },
      {
        path: 'crushed-risen-saving/create',
        component: CrushedRisenSavingComponent,
        canActivate: [requirePermission('purchase_request_form', 'add')],
        data: { title: 'Crushed Risen Saving' },
      },
      {
        path: 'crushed-risen-saving/edit/:id',
        component: CrushedRisenSavingComponent,
        canActivate: [requirePermission('purchase_request_form', 'update')],
        data: { title: 'Update Crushed Risen Saving' },
      },
      {
        path: 'receipt-from-production/create',
        component: AddReceiptFromProduction,
        canActivate: [requirePermission('receipt_from_production_form', 'add')],
        data: { title: 'Add Receipt from Production' },
      },
      {
        path: 'delivery',
        component: Delivery,
        canActivate: [requirePermission('delivery_form', 'list')],
        data: { title: 'Delivery' },
      },
      {
        path: 'delivery/create',
        component: AddDelivery,
        canActivate: [requirePermission('delivery_form', 'add')],
        data: { title: 'Add Delivery' },
      },
      {
        path: 'delivery/edit/:id',
        component: AddDelivery,
        canActivate: [requirePermission('delivery_form', 'update')],
        data: { title: 'Edit Delivery' },
      },
      {
        path: 'inventory-transfer',
        component: InventoryTransfer,
        canActivate: [requirePermission('inventory_transfer_form', 'list')],
        data: { title: 'Inventory transfer' },
      },
      {
        path: 'inventory-transfer/create',
        component: AddInventoryTransfer,
        canActivate: [requirePermission('inventory_transfer_form', 'add')],
        data: { title: 'Add Inventory Transfer' },
      },
      {
        path: 'inventory-transfer/edit/:id',
        component: AddInventoryTransfer,
        canActivate: [requirePermission('inventory_transfer_form', 'update')],
        data: { title: 'Edit Inventory Transfer' },
      },
      {
        path: 'inventory-transfer-request',
        component: InventoryTransferRequest,
        canActivate: [requirePermission('inventory_transfer_request_form', 'list')],
        data: { title: 'Inventory Transfer Request' },
      },
      {
        path: 'inventory-transfer-request/create',
        component: AddInventoryTransferRequest,
        canActivate: [requirePermission('inventory_transfer_request_form', 'add')],
        data: { title: 'Add Inventory Transfer Request' },
      },
      {
        path: 'inventory-transfer-request/edit/:id',
        component: AddInventoryTransferRequest,
        canActivate: [requirePermission('inventory_transfer_request_form', 'update')],
        data: { title: 'Edit Inventory Transfer Request' },
      },
      {
        path: 'receipt-from-production/edit/:id',
        component: AddReceiptFromProduction,
        canActivate: [requirePermission('receipt_from_production_form', 'update')],
        data: { title: 'Edit Receipt from Production' },
      },
      {
        path: 'good-issue',
        component: GoodIssue,
        canActivate: [requirePermission('good_issue_form', 'list')],
        data: { title: 'Good Issue' },
      },
      {
        path: 'good-issue/create',
        component: AddGoodIssue,
        canActivate: [requirePermission('good_issue_form', 'add')],
        data: { title: 'Add Good Issue' },
      },
      {
        path: 'good-issue/edit/:id',
        component: AddGoodIssue,
        canActivate: [requirePermission('good_issue_form', 'update')],
        data: { title: 'Edit Good Issue' },
      },
    ],
  },
];
