import { describe, expect, it } from 'vitest';
import { OitmItem } from '../../../constants/oitm-items';
import { getWarehouseStock } from './purchase-request-stock.util';

describe('getWarehouseStock', () => {
  const item: OitmItem = {
    itemCode: 'FG-Own-B-00000001',
    itemName: 'Finished good',
    uom: 'EA',
    onHand: 12960,
    batches: [
      { batchNumber: 'BATCH-01', warehouse: 'PSH-WH03', quantity: 9900 },
      { batchNumber: 'BATCH-02', warehouse: 'PSH-WH06', quantity: 3060 },
      { batchNumber: 'BATCH-03', warehouse: 'PSH-WH06', quantity: '40' },
    ],
  };

  it('sums batches only for the selected warehouse', () => {
    expect(getWarehouseStock(item, 'PSH-WH06')).toBe(3100);
    expect(getWarehouseStock(item, 'psh-wh03')).toBe(9900);
  });

  it('returns zero when the selected warehouse has no matching batches', () => {
    expect(getWarehouseStock(item, 'PSH-WH99')).toBe(0);
  });

  it('returns null until a warehouse is selected', () => {
    expect(getWarehouseStock(item, '')).toBeNull();
  });
});
