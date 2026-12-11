import { readFile } from "node:fs/promises";
import { scopeProductToBranch } from "../lib/branchStock.ts";
import type { Product } from "../lib/types";

const [codesFile, apiBase, locationId] = process.argv.slice(2);

if (!codesFile || !apiBase || !locationId) {
  console.error(
    "Uso: node scripts/check-branch-stock.ts <codigos.txt> <API_URL> <location_id>"
  );
  process.exit(2);
}

const codes = (await readFile(codesFile, "utf8"))
  .split(/\r?\n/)
  .map(line => line.trim())
  .filter(Boolean);

if (codes.length === 0) {
  console.error("El archivo de códigos está vacío.");
  process.exit(2);
}

const base = apiBase.replace(/\/+$/, "");
let found = 0;
let ok = 0;
let notFound = 0;
let failures = 0;
let warnings = 0;
let productsWithLocation = 0;
let productsWithPositiveStock = 0;

for (const [index, code] of codes.entries()) {
  try {
    const response = await fetch(
      `${base}/products/${encodeURIComponent(code)}`,
      { headers: { "X-Brand": "wb" } }
    );

    if (response.status === 404) {
      notFound++;
      console.info(JSON.stringify({
        level: "info",
        event: "branch_stock_not_found",
        code,
      }));
      continue;
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const product = await response.json() as Product;
    if (
      !Array.isArray(product.stock) ||
      !Array.isArray(product.stock_by_size) ||
      !Array.isArray(product.all_sizes) ||
      !Array.isArray(product.available_sizes)
    ) {
      throw new Error("Respuesta sin listas de inventario/tallas válidas");
    }

    found++;

    if (product.stock.length >= 20) {
      warnings++;
      console.warn(JSON.stringify({
        level: "warn",
        event: "branch_stock_inventory_limit",
        code,
        stockRows: product.stock.length,
        warning: "inventoryLevels(first: 20) podría omitir sucursales",
      }));
    }

    const rawBranchStock = product.stock.filter(
      row => row.location_id === locationId
    );

    if (rawBranchStock.length > 0) productsWithLocation++;
    if (rawBranchStock.some(row => row.available > 0)) {
      productsWithPositiveStock++;
    }

    const scoped = scopeProductToBranch(product, locationId);
    const errors: string[] = [];

    if (scoped.stock.some(row => row.location_id !== locationId)) {
      errors.push("stock acotado contiene otra sucursal");
    }
    if (scoped.stock_by_size.some(row => row.location_id !== locationId)) {
      errors.push("stock_by_size acotado contiene otra sucursal");
    }
    if (scoped.available_sizes.some(size =>
      !product.stock_by_size.some(row =>
        row.location_id === locationId &&
        row.size === size &&
        row.available > 0
      )
    )) {
      errors.push("talla disponible sin existencia positiva en datos crudos");
    }

    if (product.size) {
      const stockRow = rawBranchStock[0];
      const sizeRow = product.stock_by_size.find(row =>
        row.location_id === locationId && row.size === product.size
      );

      if (stockRow || sizeRow) {
        if (!stockRow || !sizeRow) {
          errors.push("falta fila cruda de stock o de la talla escaneada");
        } else if (stockRow.available !== sizeRow.available) {
          errors.push(
            `stock crudo ${stockRow.available} != talla escaneada ${sizeRow.available}`
          );
        }
      }
    }

    if (errors.length > 0) {
      failures++;
      console.error(JSON.stringify({
        level: "error",
        event: "branch_stock_failed",
        code,
        errors,
      }));
    } else {
      ok++;
      console.info(JSON.stringify({
        level: "info",
        event: "branch_stock_ok",
        code,
        total: scoped.stock.reduce((sum, row) => sum + row.available, 0),
      }));
    }
  } catch (error) {
    failures++;
    console.error(JSON.stringify({
      level: "error",
      event: "branch_stock_failed",
      code,
      error: error instanceof Error ? error.message : String(error),
    }));
  } finally {
    if (index < codes.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
}

if (found === 0) {
  failures++;
  console.error(JSON.stringify({
    level: "error",
    event: "branch_stock_sample_failed",
    error: "No se encontró ningún producto para verificar",
  }));
} else if (productsWithLocation === 0) {
  failures++;
  console.error(JSON.stringify({
    level: "error",
    event: "branch_stock_location_failed",
    error: "location_id no aparece en ningún producto",
    locationId,
  }));
}

console.info(JSON.stringify({
  level: failures > 0 ? "error" : "info",
  event: "branch_stock_summary",
  found,
  ok,
  notFound,
  failures,
  warnings,
  productsWithLocation,
  productsWithPositiveStock,
}));

if (failures > 0) process.exitCode = 1;
