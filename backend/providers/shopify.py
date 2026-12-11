from fastapi import HTTPException
from shopify.client import shopify_query_with_vars
from shopify.querys import PRODUCT_BY_BARCODE_QUERY
from providers.base import ProductProvider, resolve_prices
from config import BrandConfig


class ShopifyProductAdapter(ProductProvider):
    """
    Adaptador (Adapter) — implementa ProductProvider usando la API de Shopify.
    Recibe BrandConfig para soportar múltiples tiendas con un solo backend.
    """

    def __init__(self, brand_cfg: BrandConfig) -> None:
        self.brand_cfg = brand_cfg

    async def get_product(self, barcode: str, location_id: str | None = None) -> dict:
        data = await shopify_query_with_vars(
            PRODUCT_BY_BARCODE_QUERY,
            {
                "barcode": f"barcode:{barcode}",
                "locationId": location_id,
                "withLocation": location_id is not None,
            },
            self.brand_cfg,
        )
        return self._parse(data)

    # ── Parseo interno ────────────────────────────────────────────────────────

    def _parse(self, data: dict) -> dict:
        edges = data["data"]["productVariants"]["edges"]
        if not edges:
            raise HTTPException(status_code=404, detail="Producto no encontrado")

        node    = edges[0]["node"]
        product = node["product"]

        options_map      = {o["name"]: o["value"] for o in node["selectedOptions"]}
        color            = options_map.get("Color")
        size_option_name = next(
            (o["name"] for o in node["selectedOptions"] if o["name"] != "Color"), None
        )
        size = options_map.get(size_option_name) if size_option_name else None

        all_sizes = []
        if size_option_name:
            for opt in product["options"]:
                if opt["name"] == size_option_name:
                    all_sizes = opt["values"]
                    break

        available_sizes = []
        stock_by_size: list[dict] = []
        for v_edge in product["variants"]["edges"]:
            v      = v_edge["node"]
            v_opts = {o["name"]: o["value"] for o in v["selectedOptions"]}
            same_color = color is None or v_opts.get("Color") == color
            if not same_color:
                continue
            v_size = v_opts.get(size_option_name) if size_option_name else None
            if v["availableForSale"] and v_size:
                available_sizes.append(v_size)
            # Inventario por talla y sucursal
            if v_size and "inventoryItem" in v and v["inventoryItem"]:
                for inv_edge in v["inventoryItem"]["inventoryLevels"]["edges"]:
                    inv = inv_edge["node"]
                    qty = next(
                        (q["quantity"] for q in inv["quantities"] if q["name"] == "available"), 0
                    )
                    stock_by_size.append({
                        "size":          v_size,
                        "location_id":   inv["location"]["id"],
                        "location_name": inv["location"]["name"],
                        "available":     qty,
                    })

        all_images = [e["node"]["url"] for e in product["images"]["edges"]]
        if color:
            color_images = [
                e["node"]["url"] for e in product["images"]["edges"]
                if color in (e["node"]["altText"] or "")
            ]
            images = color_images if color_images else all_images
        else:
            images = all_images

        stock = [
            {
                "location_id":   e["node"]["location"]["id"],
                "location_name": e["node"]["location"]["name"],
                "available":     next(
                    (q["quantity"] for q in e["node"]["quantities"] if q["name"] == "available"), 0
                ),
            }
            for e in node["inventoryItem"]["inventoryLevels"]["edges"]
        ]

        metafields = {
            e["node"]["key"]: e["node"]["value"]
            for e in product["metafields"]["edges"]
            if e["node"]["namespace"] == "custom"
        }

        contextual_pricing = node.get("contextualPricing")
        if contextual_pricing is not None:
            current_price = float(contextual_pricing["price"]["amount"])
            compare_at = contextual_pricing["compareAtPrice"]
            original_price = compare_at["amount"] if compare_at is not None else None
        else:
            current_price = float(node["price"])
            original_price = node["compareAtPrice"]
        price, price_sale = resolve_prices(current_price, original_price)

        return {
            "name":             product["title"],
            "sku":              node["sku"],
            "price":            price,
            "priceSale":        price_sale,
            "vendor":           product["vendor"],
            "category":         product["productType"],
            "subcategory":      metafields.get("categoria"),
            "color":            color,
            "size":             size,
            "size_option_name": size_option_name,
            "images":           images,
            "all_sizes":        all_sizes,
            "available_sizes":  available_sizes,
            "stock":            stock,
            "stock_by_size":    stock_by_size,
            "metafields":       metafields,
        }
