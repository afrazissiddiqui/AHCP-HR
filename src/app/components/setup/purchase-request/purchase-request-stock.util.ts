import { OitmItem } from '../../../constants/oitm-items';

export function getWarehouseStock(item: OitmItem, warehouseCode: string): number | null {
  const normalizedWarehouse = warehouseCode.trim().toLowerCase();
  if (!normalizedWarehouse) {
    return null;
  }

  return (item.batches ?? [])
    .filter((batch) => batch.warehouse.trim().toLowerCase() === normalizedWarehouse)
    .reduce((total, batch) => {
      const quantity = Number(batch.quantity);
      return Number.isFinite(quantity) ? total + quantity : total;
    }, 0);
}
