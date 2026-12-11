import asyncio
import unittest
from unittest.mock import AsyncMock, patch

from config import BrandConfig
from providers.shopify import ShopifyProductAdapter
from routers.products import get_product, _product_cache
from fastapi import HTTPException


LOCATION_ID = "gid://shopify/Location/88312348857"
OTHER_LOCATION_ID = "gid://shopify/Location/88312348858"
BARCODE = "7506499532457"


def brand_config() -> BrandConfig:
    return BrandConfig(
        brand="wb", client_id="", client_secret="", domain="example.myshopify.com",
        api_version="2026-04", location_pins={LOCATION_ID: "1234", OTHER_LOCATION_ID: "5678"},
    )


def shopify_response(contextual_pricing=None) -> dict:
    variant = {
        "sku": "SKU", "price": "1399.00", "compareAtPrice": None,
        "selectedOptions": [],
        "inventoryItem": {"inventoryLevels": {"edges": []}},
        "product": {
            "title": "Producto", "vendor": "WB", "productType": "Botas",
            "options": [], "variants": {"edges": []}, "images": {"edges": []},
            "metafields": {"edges": []},
        },
    }
    if contextual_pricing is not None:
        variant["contextualPricing"] = contextual_pricing
    return {"data": {"productVariants": {"edges": [{"node": variant}]}}}


class ContextualPricingTests(unittest.TestCase):
    def test_parse_uses_contextual_offer(self):
        contextual = {
            "price": {"amount": "699.0"},
            "compareAtPrice": {"amount": "1399.0"},
        }
        result = ShopifyProductAdapter(brand_config())._parse(shopify_response(contextual))
        self.assertEqual((result["price"], result["priceSale"]), (1399.0, 699.0))

    def test_parse_without_context_uses_base_price(self):
        result = ShopifyProductAdapter(brand_config())._parse(shopify_response())
        self.assertEqual((result["price"], result["priceSale"]), (1399.0, None))

    def test_contextual_price_without_comparison_is_not_a_sale(self):
        contextual = {"price": {"amount": "699.0"}, "compareAtPrice": None}
        result = ShopifyProductAdapter(brand_config())._parse(shopify_response(contextual))
        self.assertEqual((result["price"], result["priceSale"]), (699.0, None))

    def test_query_disables_context_without_location(self):
        adapter = ShopifyProductAdapter(brand_config())
        query = AsyncMock(return_value=shopify_response())
        with patch("providers.shopify.shopify_query_with_vars", query):
            asyncio.run(adapter.get_product(BARCODE))
        variables = query.await_args.args[1]
        self.assertEqual(variables["barcode"], f"barcode:{BARCODE}")
        self.assertIsNone(variables["locationId"])
        self.assertFalse(variables["withLocation"])

    def test_query_enables_context_for_location(self):
        adapter = ShopifyProductAdapter(brand_config())
        query = AsyncMock(return_value=shopify_response())
        with patch("providers.shopify.shopify_query_with_vars", query):
            asyncio.run(adapter.get_product(BARCODE, LOCATION_ID))
        variables = query.await_args.args[1]
        self.assertEqual(variables["locationId"], LOCATION_ID)
        self.assertTrue(variables["withLocation"])

    def test_invalid_location_is_rejected_before_provider(self):
        with patch("routers.products.get_brand_config", return_value=brand_config()), \
             patch("routers.products.get_provider") as provider:
            with self.assertRaises(HTTPException) as error:
                asyncio.run(get_product(BARCODE, x_brand="wb", location_id="invalid"))
            self.assertEqual(error.exception.status_code, 400)
            provider.assert_not_called()

    def test_cache_is_separate_for_location(self):
        _product_cache.clear()
        provider = AsyncMock()
        provider.get_product.side_effect = [
            {"price": 1399.0, "priceSale": None},
            {"price": 1399.0, "priceSale": 699.0},
            {"price": 1399.0, "priceSale": 799.0},
        ]
        with patch("routers.products.get_brand_config", return_value=brand_config()), \
             patch("routers.products.get_provider", return_value=provider):
            base = asyncio.run(get_product(BARCODE, x_brand="wb", location_id=None))
            branch = asyncio.run(get_product(BARCODE, x_brand="wb", location_id=LOCATION_ID))
            other_branch = asyncio.run(get_product(BARCODE, x_brand="wb", location_id=OTHER_LOCATION_ID))
            branch_again = asyncio.run(get_product(BARCODE, x_brand="wb", location_id=LOCATION_ID))
        self.assertIsNone(base["priceSale"])
        self.assertEqual(branch["priceSale"], 699.0)
        self.assertEqual(other_branch["priceSale"], 799.0)
        self.assertEqual(branch_again["priceSale"], 699.0)
        self.assertEqual(provider.get_product.await_count, 3)
        _product_cache.clear()
