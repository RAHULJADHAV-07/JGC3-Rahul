"""V-7.11.0: Post Shipment → Costing, the supplier commission board, boxes per
container on the item, and the unified price list (purchase price, estimated
cost of a piece, margin, calculated and final FOB, actual profit)."""
import math
import unittest
from types import SimpleNamespace as NS

from tests.base import ApiCase
from app import calc, models, options, schemas
from app.database import SessionLocal


def item(**kw):
    base = dict(id="x", gd="", code="", packing=100, type_up=0, bg_per_box=0.0, p_per_box=0.0, sticker_mult=1.0,
                sticker_round=False, stickers_fixed=0.0, label_spoilage=1.0, unit_value=0.0, value_mode="piece",
                unit_fob100=0.0, fob_mode="100", volume=0.0, net_per_box=0.0, gross_per_box=0.0, uom="PCS",
                supplier_id=None, boxes_per_container=None)
    base.update(kw)
    return NS(**base)


def line(lid, it, boxes, sup):
    return NS(id=lid, item_id=it.id, supplier_id=sup, boxes=boxes, unit_value=None, value_mode=None,
              unit_fob100=None, fob_mode=None)


INPUTS = {"barcode_sheet": 20.0, "carton_price": 56.0, "transport": 2500.0, "other": 5000.0, "bank": 500.0,
          "insurance": 250.0, "coo": 100.0, "realization_rate": 92.0}


class InvoiceArithmetic(unittest.TestCase):
    """The worked example of the brief, column by column."""

    def setUp(self):
        # A: Kiran, 10 boxes of 100 → 1000 pcs, 100 stickers a box, 125 to a sheet → 8 sheets.
        self.a = item(id="a", gd="A1", code="A1", packing=100, type_up=125, p_per_box=100.0,
                      unit_value=2.0, unit_fob100=10.0, fob_mode="100", supplier_id="kiran")
        # B: Hansa, 30 boxes of 50 → 1500 pcs, (10+50)×1.1 = 66 a box → 1980 labels → 20 sheets.
        self.b = item(id="b", gd="B1", code="B1", packing=50, type_up=100, bg_per_box=10.0, p_per_box=50.0,
                      sticker_mult=1.1, unit_value=5.0, unit_fob100=0.08, fob_mode="piece", supplier_id="hansa")
        self.inv = NS(lines=[line("la", self.a, 10, "kiran"), line("lb", self.b, 30, "hansa")])
        self.out = calc.invoice_costing(self.inv, {"a": self.a, "b": self.b}, dict(INPUTS), {"hansa": 3.0})
        self.r = {r["item_id"]: r for r in self.out["rows"]}

    def test_item_details(self):
        a, b = self.r["a"], self.r["b"]
        self.assertEqual((a["pieces"], a["boxes"], a["sheets"]), (1000, 10, 8))
        self.assertEqual((b["pieces"], b["boxes"], b["sheets"]), (1500, 30, 20))

    def test_purchase_barcode_and_carton(self):
        a, b = self.r["a"], self.r["b"]
        self.assertAlmostEqual(a["purchase"], 2000.0)
        self.assertAlmostEqual(b["purchase"], 7500.0)
        self.assertAlmostEqual(a["barcode"], 8 * 20.0)
        self.assertAlmostEqual(b["barcode"], 20 * 20.0)
        self.assertAlmostEqual(a["carton"], 10 * 56.0)          # 10 boxes × ₹56 = ₹560
        self.assertAlmostEqual(b["carton"], 30 * 56.0)

    def test_overheads_are_spread_by_pieces_not_split_evenly(self):
        a, b = self.r["a"], self.r["b"]
        for k in calc.COST_OVERHEADS:
            self.assertAlmostEqual(a[k], INPUTS[k] * 1000 / 2500, msg=k)
            self.assertAlmostEqual(b[k], INPUTS[k] * 1500 / 2500, msg=k)
            self.assertAlmostEqual(a[k] + b[k], INPUTS[k], msg=k)   # nothing lost, nothing doubled
            self.assertNotAlmostEqual(a[k], b[k], msg=k)

    def test_commission_only_for_suppliers_on_the_board(self):
        self.assertEqual(self.r["a"]["commission"], 0.0)
        self.assertAlmostEqual(self.r["b"]["commission"], 7500 * 0.03)

    def test_total_cost_sales_profit(self):
        a, b = self.r["a"], self.r["b"]
        self.assertAlmostEqual(a["total_cost"], 2000 + 160 + 560 + 1000 + 2000 + 200 + 100 + 40)
        self.assertAlmostEqual(b["total_cost"], 7500 + 400 + 1680 + 1500 + 3000 + 300 + 150 + 60 + 225)
        self.assertAlmostEqual(a["usd"], 100.0)                   # 1000 pcs × $10 / 100
        self.assertAlmostEqual(a["sales"], 100.0 * 92)
        self.assertAlmostEqual(b["sales"], 1500 * 0.08 * 92)
        self.assertAlmostEqual(a["profit"], a["sales"] - a["total_cost"])

    def test_profit_percentage_is_on_purchase_value(self):
        a = self.r["a"]
        self.assertAlmostEqual(a["profit_pct"], a["profit"] * 100 / a["purchase"])
        self.assertNotAlmostEqual(a["profit_pct"], a["profit"] * 100 / a["sales"])

    def test_total_row_sums_every_column(self):
        t = self.out["totals"]
        for k in calc.COSTING_SUMS:
            self.assertAlmostEqual(t[k], self.r["a"][k] + self.r["b"][k], msg=k)
        self.assertAlmostEqual(t["profit_pct"], t["profit"] * 100 / t["purchase"])
        self.assertEqual(self.out["container"]["pieces"], 2500)

    def test_realisation_rate_moves_sales_profit_and_percentage_only(self):
        again = calc.invoice_costing(self.inv, {"a": self.a, "b": self.b}, {**INPUTS, "realization_rate": 80.0}, {"hansa": 3.0})
        a = {r["item_id"]: r for r in again["rows"]}["a"]
        self.assertAlmostEqual(a["total_cost"], self.r["a"]["total_cost"])
        self.assertAlmostEqual(a["sales"], 100.0 * 80)
        self.assertNotAlmostEqual(a["profit"], self.r["a"]["profit"])

    def test_supplier_summary(self):
        s = {x["supplier_id"]: x for x in self.out["suppliers"]}
        self.assertEqual(set(s), {"kiran", "hansa"})
        self.assertAlmostEqual(s["hansa"]["commission"], 225.0)
        self.assertEqual(s["kiran"]["lines"], 1)

    def test_nothing_to_divide_by_is_nothing_not_an_error(self):
        empty = calc.invoice_costing(NS(lines=[line("l0", self.a, 0, "kiran")]), {"a": self.a}, dict(INPUTS))
        r = empty["rows"][0]
        self.assertEqual((r["transport"], r["profit_pct"]), (0.0, 0.0))
        self.assertTrue(all(not isinstance(v, float) or math.isfinite(v) for v in r.values()))

    def test_no_labels_per_sheet_is_flagged(self):
        c = item(id="c", packing=10, type_up=0, p_per_box=10.0, unit_value=1.0)
        out = calc.invoice_costing(NS(lines=[line("lc", c, 5, None)]), {"c": c}, dict(INPUTS))
        self.assertTrue(out["rows"][0]["no_sheets"])
        self.assertEqual(out["rows"][0]["barcode"], 0.0)


class Inputs(unittest.TestCase):
    def test_gaps_come_from_the_dashboard_and_the_rate_is_provisional(self):
        p = schemas.CostParams(barcode_sheet=21, carton_price=55, transport_fcl=24000, other_fcl=48000, real_rate=88)
        got = calc.costing_inputs({"bank": 700}, p)
        self.assertEqual((got["barcode_sheet"], got["carton_price"], got["transport"], got["other"]), (21, 55, 24000, 48000))
        self.assertEqual((got["bank"], got["insurance"], got["coo"]), (700, 0, 0))
        self.assertFalse(got["realization_set"])
        self.assertEqual(got["realization_rate"], 88)
        got = calc.costing_inputs({"realization_rate": 92}, p)
        self.assertTrue(got["realization_set"])
        self.assertEqual(got["realization_rate"], 92)


class PieceEstimate(unittest.TestCase):
    """The same case scripts/test-unit.mjs works through lib/priceCosting.js."""
    P = schemas.CostParams(barcode_sheet=20, carton_price=56, transport_fcl=25000, other_fcl=50000, ex_rate=91, real_rate=88)

    def test_the_shared_case(self):
        it = item(packing=100, boxes_per_container=500, type_up=125, p_per_box=100.0)
        e = calc.price_estimate(0.80, it, self.P, commission_pct=3, margin_pct=10, final_fob_pc=0.01)
        self.assertAlmostEqual(e["barcode"], 0.16)
        self.assertAlmostEqual(e["carton"], 0.56)
        self.assertEqual(e["container_pcs"], 50000)
        self.assertAlmostEqual(e["transport"], 0.5)
        self.assertAlmostEqual(e["other"], 1.0)
        self.assertAlmostEqual(e["commission"], 0.024)
        self.assertAlmostEqual(e["cost"], 3.044)
        self.assertAlmostEqual(e["fob_calc"], 3.044 * 1.1 / 91)
        self.assertAlmostEqual(e["actual_pct"], (0.01 * 88 - 3.044) * 100 / 3.044)

    def test_boxes_per_container_falls_back_to_the_volume(self):
        own = item(boxes_per_container=500, volume=0.1)
        self.assertEqual(calc.boxes_per_container(own), (500, "item"))
        est = item(volume=0.1)
        self.assertEqual(calc.boxes_per_container(est), (calc.boxes_per_fcl(est), "volume"))
        self.assertEqual(calc.boxes_per_container(item()), (0, "none"))
        e = calc.price_estimate(1.0, item(), self.P)
        self.assertEqual((e["transport"], e["other"]), (0.0, 0.0))
        self.assertIsNone(e["actual_pct"])


class Api(ApiCase):
    def costing(self, inv, **kw):
        return self.ok(self.client.get(f"/api/costing/invoice/{inv['id']}"))

    def test_item_keeps_its_boxes_per_container(self):
        it = self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"boxes_per_container": 500}))
        self.assertEqual(it["boxes_per_container"], 500)
        it = self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"code": "I1"}))
        self.assertEqual(it["boxes_per_container"], 500)          # an edit of something else keeps it
        it = self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"boxes_per_container": None}))
        self.assertIsNone(it["boxes_per_container"])
        self.assertEqual(self.client.put(f"/api/items/{self.i[1]}", json={"boxes_per_container": -5}).status_code, 422)
        new = self.ok(self.client.post("/api/items", json={"code": "PP1509", "packing": 20, "boxes_per_container": 500}))
        self.assertEqual(new["boxes_per_container"], 500)

    def test_commission_is_the_suppliers_own(self):
        # V-7.12.0: kept on the supplier (Setup → Suppliers → Commission %).
        self.assertEqual(self.ok(self.client.get("/api/options"))["supplier_commission"], [])
        self.ok(self.client.put(f"/api/suppliers/{self.sup2['id']}", json={"commission_pct": 3}))
        o = self.ok(self.client.get("/api/options"))
        self.assertEqual(o["supplier_commission"], [{"supplier_id": self.sup2["id"], "pct": 3.0}])

    def test_commission_board_saves_as_given(self):
        rows = self.ok(self.client.put("/api/options/commission", json={"rows": [
            {"supplier_id": self.sup["id"], "pct": 2.5}, {"supplier_id": self.sup["id"], "pct": 9}]}))["rows"]
        self.assertEqual(rows, [{"supplier_id": self.sup["id"], "pct": 2.5}])   # once each, first wins
        self.assertEqual(self.ok(self.client.get("/api/options"))["supplier_commission"], rows)
        self.ok(self.client.put("/api/options/commission", json={"rows": []}))
        self.assertEqual(self.ok(self.client.get("/api/options"))["supplier_commission"], [])   # emptied stays empty
        self.assertEqual(self.client.put("/api/options/commission", json={"rows": [{"supplier_id": "nobody", "pct": 1}]}).status_code, 404)
        self.assertEqual(self.client.put("/api/options/commission", json={"rows": [{"supplier_id": self.sup["id"], "pct": 101}]}).status_code, 422)
        self.assertEqual(self.client.put("/api/options/commission", json={"rows": [{"supplier_id": self.sup["id"], "pct": -1}]}).status_code, 422)

    def test_invoice_costing_follows_the_commercial_invoice(self):
        self.ok(self.client.put(f"/api/suppliers/{self.sup2['id']}", json={"commission_pct": 3}))
        inv = self.record("6011", {1: 5, 5: 3, 2: 2})
        out = self.costing(inv)
        db = SessionLocal()
        rank = options.item_rank(db)
        items = {i.id: i for i in db.query(models.Item).all()}
        want = [l["item_id"] for l in sorted(inv["lines"], key=lambda l: rank(items[l["item_id"]]))]
        db.close()
        self.assertEqual([r["item_id"] for r in out["rows"]], want)
        self.assertEqual(out["invoice_no"], "6011")
        by = {r["item_id"]: r for r in out["rows"]}
        # Hansa's line carries the 3 %, Kiran's none.
        self.assertAlmostEqual(by[self.i[5]]["commission"], by[self.i[5]]["purchase"] * 0.03)
        self.assertEqual(by[self.i[1]]["commission"], 0.0)
        self.assertEqual(out["container"]["pieces"], (5 + 3 + 2) * 10)

    def test_inputs_and_realisation_rate_are_kept_per_invoice(self):
        one, two = self.record("6011", {1: 5}), self.record("6012", {2: 5})
        self.assertFalse(self.costing(one)["inputs"]["realization_set"])
        saved = self.ok(self.client.put(f"/api/costing/invoice/{one['id']}", json={
            "transport": 25000, "carton_price": 56, "bank": 1200, "insurance": 800, "coo": 300, "realization_rate": 92}))
        self.assertEqual(saved["inputs"]["realization_rate"], 92)
        self.assertTrue(saved["inputs"]["realization_set"])
        self.assertAlmostEqual(saved["rows"][0]["transport"], 25000)                 # one line: the whole container
        self.assertAlmostEqual(saved["rows"][0]["carton"], 5 * 56)
        self.assertEqual(self.costing(one)["inputs"]["saved"]["realization_rate"], 92)
        self.assertFalse(self.costing(two)["inputs"]["realization_set"])               # the other invoice is untouched
        # The rate moves sales, profit and % — and nothing else.
        r92 = self.costing(one)["rows"][0]
        r80 = self.ok(self.client.post(f"/api/costing/invoice/{one['id']}/preview", json={"realization_rate": 80}))["rows"][0]
        self.assertAlmostEqual(r80["sales"], r92["usd"] * 80)
        self.assertAlmostEqual(r80["total_cost"], r92["total_cost"])
        self.assertNotAlmostEqual(r80["profit_pct"], r92["profit_pct"])
        self.assertEqual(self.costing(one)["inputs"]["realization_rate"], 92)        # a preview saves nothing
        # Null goes back to the dashboard's figure / not entered.
        back = self.ok(self.client.put(f"/api/costing/invoice/{one['id']}", json={"realization_rate": None, "transport": None}))
        self.assertFalse(back["inputs"]["realization_set"])
        self.assertEqual(back["inputs"]["transport"], back["params"]["transport_fcl"])
        self.assertEqual(back["inputs"]["bank"], 1200)

    def test_bad_figures_are_refused(self):
        inv = self.record("6011", {1: 5})
        for body in ({"bank": -1}, {"realization_rate": -2}, {"transport": 1e12}, {"coo": "abc"}):
            with self.subTest(body=body):
                self.assertEqual(self.client.put(f"/api/costing/invoice/{inv['id']}", json=body).status_code, 422)
        self.assertEqual(self.client.get("/api/costing/invoice/nope").status_code, 404)

    def test_deleting_an_invoice_takes_its_costing(self):
        inv = self.record("6011", {1: 5})
        self.ok(self.client.put(f"/api/costing/invoice/{inv['id']}", json={"bank": 5}))
        self.ok(self.client.delete(f"/api/invoices/{inv['id']}"), 204)
        self.assertEqual(self.client.get(f"/api/costing/invoice/{inv['id']}").status_code, 404)


class UnifiedPrices(ApiCase):
    def list(self):
        return self.ok(self.client.get(f"/api/prices/costing/{self.buyer['id']}"))

    def save(self, rows, day="2026-05-01", **kw):
        r = self.client.post(f"/api/prices/unified/{self.buyer['id']}", json={"effective": day, "rows": rows, **kw})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_list_carries_what_a_piece_is_costed_from(self):
        self.ok(self.client.put(f"/api/suppliers/{self.sup2['id']}", json={"commission_pct": 3}))
        self.ok(self.client.put(f"/api/items/{self.i[5]}", json={"boxes_per_container": 400}))
        rows = {r["item_id"]: r for r in self.list()["rows"]}
        self.assertEqual(len(rows), 6)
        h, k = rows[self.i[5]], rows[self.i[1]]
        self.assertEqual((h["commission_pct"], k["commission_pct"]), (3.0, 0.0))
        self.assertEqual((h["boxes_per_container"], h["bpc_from"]), (400, "item"))
        # A Kiran item starts at 500 boxes a container (V-7.12.0).
        self.assertEqual((k["boxes_per_container"], k["bpc_from"]), (500, "item"))
        self.assertEqual((k["unit_value"], k["unit_fob100"], k["fob_own"]), (100.0, 50.0, False))
        self.assertAlmostEqual(h["estimate"]["commission"], 100.0 * 0.03)
        self.assertAlmostEqual(h["estimate"]["transport"], 15000 / (400 * 10))   # the dashboard's default ₹/FCL

    def test_one_save_moves_purchase_fob_and_margin(self):
        out = self.save([{"item_id": self.i[1], "unit_value": 110.0, "unit_fob100": 55.0, "margin_pct": 10}])
        self.assertEqual((out["changed"], out["purchase"], out["fob"], out["margins"]), (1, 1, 1, 1))
        it = next(i for i in self.ok(self.client.get("/api/items")) if i["id"] == self.i[1])
        self.assertEqual((it["unit_value"], it["price_from"]), (110.0, "2026-05-01"))   # the supplier list moved the master
        self.assertEqual(it["unit_fob100"], 50.0)                                          # …but not the supplier's FOB
        row = {r["item_id"]: r for r in self.list()["rows"]}[self.i[1]]
        self.assertEqual((row["unit_value"], row["unit_fob100"], row["fob_own"], row["margin_pct"]), (110.0, 55.0, True, 10.0))
        buyer = {r["item_id"]: r for r in self.ok(self.client.get(f"/api/prices/buyer/{self.buyer['id']}"))["rows"]}
        self.assertEqual((buyer[self.i[1]]["mode"], buyer[self.i[1]]["unit_fob100"]), ("manual", 55.0))
        # A new order for this buyer is placed at both.
        self.place_order("PO9", "2026-05-02", {1: 1})
        l9 = next(l for l in self.ok(self.client.get("/api/purchase-orders/lines")) if l["po"] == "PO9")
        self.assertEqual((l9["unit_value"], l9["unit_fob100"]), (110.0, 55.0))

    def test_nothing_new_is_not_a_change(self):
        self.assertEqual(self.save([{"item_id": self.i[1], "unit_value": 100.0, "unit_fob100": 50.0}])["changed"], 0)
        self.save([{"item_id": self.i[1], "margin_pct": 8}])
        self.assertEqual(self.save([{"item_id": self.i[1], "margin_pct": 8}])["changed"], 0)
        out = self.save([{"item_id": self.i[1], "clear_margin": True}])
        self.assertEqual(out["margins"], 1)
        self.assertIsNone({r["item_id"]: r for r in self.list()["rows"]}[self.i[1]]["margin_pct"])

    def test_orders_already_placed_follow_only_when_asked(self):
        reach = self.ok(self.client.post("/api/prices/reach", json={
            "effective": "2026-01-01", "item_ids": [], "buyer_id": self.buyer["id"], "supplier_item_ids": [self.i[1]]}))
        self.assertEqual([p["po"] for p in reach["pos"]], ["PO1", "PO2"])
        self.save([{"item_id": self.i[1], "unit_value": 120.0}], day="2026-01-01")
        po1 = {l["item_id"]: l for l in self.ok(self.client.get("/api/purchase-orders/lines")) if l["po"] == "PO1"}
        self.assertEqual(po1[self.i[1]]["unit_value"], 100.0)
        out = self.save([{"item_id": self.i[1], "unit_value": 130.0, "unit_fob100": 70.0}], day="2026-01-01", apply_to_orders=True)
        self.assertEqual(out["pos"], ["PO1", "PO2"])
        po1 = {l["item_id"]: l for l in self.ok(self.client.get("/api/purchase-orders/lines")) if l["po"] == "PO1"}
        self.assertEqual((po1[self.i[1]]["unit_value"], po1[self.i[1]]["unit_fob100"]), (130.0, 70.0))

    def test_refusals(self):
        r = self.client.post(f"/api/prices/unified/{self.buyer['id']}", json={"effective": "2999-01-01", "rows": [{"item_id": self.i[1], "unit_value": 1}]})
        self.assertEqual(r.status_code, 422)
        r = self.client.post(f"/api/prices/unified/{self.buyer['id']}", json={"effective": "2026-01-01", "rows": [{"item_id": "nope", "unit_value": 1}]})
        self.assertEqual(r.status_code, 404)
        r = self.client.post("/api/prices/unified/nobody", json={"effective": "2026-01-01", "rows": [{"item_id": self.i[1], "unit_value": 1}]})
        self.assertEqual(r.status_code, 404)
        r = self.client.post(f"/api/prices/unified/{self.buyer['id']}", json={"effective": "2026-01-01", "rows": [{"item_id": self.i[1], "margin_pct": -101}]})
        self.assertEqual(r.status_code, 422)

    def test_an_item_or_buyer_deleted_takes_its_margins(self):
        new = self.ok(self.client.post("/api/items", json={"code": "Z9", "packing": 10}))
        self.client.post(f"/api/prices/unified/{self.buyer['id']}", json={"effective": "2026-01-01", "rows": [{"item_id": new["id"], "margin_pct": 5}]})
        self.ok(self.client.delete(f"/api/items/{new['id']}"), 204)
        db = SessionLocal()
        self.assertEqual(db.query(models.PriceMargin).filter_by(item_id=new["id"]).count(), 0)
        db.close()


class Rights(ApiCase):
    def as_user(self, access):
        from app.security import create_token, hash_password
        db = SessionLocal()
        u = models.User(email=f"{'-'.join(access) or 'none'}@jaikvin-test.com".replace(".", ""), password_hash=hash_password("x"),
                        role="user", status="active", access=list(access), email_verified=True, token_version=1, name="U")
        db.add(u)
        db.commit()
        from app.config import settings
        self.client.cookies.set(settings.cookie_name, create_token(u.id, 1))
        db.close()

    def test_who_may_cost_what(self):
        inv = self.record("6011", {1: 5})
        self.as_user(["post-shipment"])
        self.assertEqual(self.client.get(f"/api/costing/invoice/{inv['id']}").status_code, 403)
        self.as_user(["reports.costing"])
        self.assertEqual(self.client.get(f"/api/costing/invoice/{inv['id']}").status_code, 200)
        self.assertEqual(self.client.put(f"/api/costing/invoice/{inv['id']}", json={"bank": 1}).status_code, 200)
        self.assertEqual(self.client.get(f"/api/prices/costing/{self.buyer['id']}").status_code, 403)
        self.as_user(["reports.prices"])
        self.assertEqual(self.client.get("/api/costing/params").status_code, 200)       # the dashboard sits on the price list
        self.assertEqual(self.client.put("/api/costing/params", json={"ex_rate": 91}).status_code, 200)
        self.assertEqual(self.client.get(f"/api/prices/costing/{self.buyer['id']}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/costing/invoice/{inv['id']}").status_code, 403)
        self.as_user(["setup.parties"])
        self.assertEqual(self.client.put("/api/options/commission", json={"rows": []}).status_code, 200)
        self.as_user(["shipment.packing"])
        self.assertEqual(self.client.put("/api/options/commission", json={"rows": []}).status_code, 403)
