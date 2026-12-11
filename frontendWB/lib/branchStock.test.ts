import assert from "node:assert/strict";
import { test } from "node:test";
import { scopeProductToBranch } from "./branchStock.ts";
import type { Product } from "./types";

const product: Product = {
  name: "Camisa",
  sku: "WB-1",
  price: 100,
  priceSale: null,
  vendor: "WB",
  category: "Ropa",
  subcategory: null,
  color: "Negro",
  size: "M",
  size_option_name: "Talla",
  images: [],
  all_sizes: ["S", "M", "L"],
  available_sizes: ["S", "M", "L"],
  stock: [
    { location_id: "eventos", location_name: "Eventos WB", available: 0 },
    { location_id: "otra", location_name: "Otra", available: 7 },
  ],
  stock_by_size: [
    { size: "S", location_id: "eventos", location_name: "Eventos WB", available: 0 },
    { size: "M", location_id: "eventos", location_name: "Eventos WB", available: 0 },
    { size: "L", location_id: "eventos", location_name: "Eventos WB", available: 2 },
    { size: "S", location_id: "otra", location_name: "Otra", available: 7 },
    { size: "M", location_id: "otra", location_name: "Otra", available: 4 },
  ],
  metafields: {},
};

test("restringe el stock y el stock por talla al location_id", () => {
  const scoped = scopeProductToBranch(product, "eventos");

  assert.deepEqual(scoped.stock, [product.stock[0]]);
  assert.deepEqual(scoped.stock_by_size, product.stock_by_size.slice(0, 3));
  assert.notStrictEqual(scoped, product);
});

test("solo marca tallas con existencia positiva en la sucursal", () => {
  assert.deepEqual(scopeProductToBranch(product, "eventos").available_sizes, ["L"]);
});

test("una sucursal sin filas queda sin stock ni tallas disponibles", () => {
  const scoped = scopeProductToBranch(product, "inexistente");

  // El total va antes: deepEqual(..., []) estrecha scoped.stock a never[] en tsc.
  assert.equal(scoped.stock.reduce((sum, row) => sum + row.available, 0), 0);
  assert.deepEqual(scoped.stock, []);
  assert.deepEqual(scoped.stock_by_size, []);
  assert.deepEqual(scoped.available_sizes, []);
});

test("un producto sin tallas descarta la disponibilidad global", () => {
  const unsized: Product = {
    ...product,
    size: null,
    size_option_name: null,
    all_sizes: [],
    available_sizes: ["M"],
    stock_by_size: [],
  };

  const scoped = scopeProductToBranch(unsized, "eventos");

  assert.deepEqual(scoped.stock, [unsized.stock[0]]);
  assert.deepEqual(scoped.stock_by_size, []);
  assert.deepEqual(scoped.available_sizes, []);
  assert.equal(scoped.name, unsized.name);
});

test("no muta el producto de entrada", () => {
  const snapshot = structuredClone(product);
  const scoped = scopeProductToBranch(product, "eventos");

  assert.deepEqual(product, snapshot);
  assert.notStrictEqual(scoped.stock, product.stock);
  assert.notStrictEqual(scoped.stock_by_size, product.stock_by_size);
  assert.notStrictEqual(scoped.available_sizes, product.available_sizes);
});
