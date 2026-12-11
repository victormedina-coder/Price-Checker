import type { Product } from "./types";

export function scopeProductToBranch(product: Product, locationId: string): Product {
  const stock = product.stock.filter(row => row.location_id === locationId);
  const stockBySize = product.stock_by_size.filter(row => row.location_id === locationId);
  const availableSizes = product.all_sizes.length > 0
    ? product.all_sizes.filter(size =>
        stockBySize.some(row => row.size === size && row.available > 0)
      )
    : [];

  return {
    ...product,
    stock,
    stock_by_size: stockBySize,
    available_sizes: availableSizes,
  };
}
