"""V-7.12.0: Setup → Suppliers carries the cartons choice and the commission %,
Setup → Statutory details keeps the exporter's numbers, Kiran / VP / Hansa
items fill a container at 500 boxes, and the old commission board is carried
onto the suppliers once."""
import json
from types import SimpleNamespace as NS

from sqlalchemy import text

from tests.base import ApiCase
from app import calc, migrate, models
from app.database import SessionLocal, engine


class Suppliers(ApiCase):
    def test_cartons_and_commission_round_trip(self):
        s = self.ok(self.client.get("/api/suppliers"))
        self.assertTrue(all(x["cartons"] is True for x in s))                 # unset reads as Yes
        self.assertTrue(all(x["commission_pct"] is None for x in s))
        out = self.ok(self.client.put(f"/api/suppliers/{self.sup['id']}", json={"cartons": "No", "commission_pct": "2.5"}))
        self.assertEqual((out["cartons"], out["commission_pct"]), (False, 2.5))
        out = self.ok(self.client.put(f"/api/suppliers/{self.sup['id']}", json={"commission_pct": ""}))
        self.assertIsNone(out["commission_pct"])                               # blank = none
        self.assertFalse(out["cartons"])                                       # untouched by another edit
        made = self.ok(self.client.post("/api/suppliers", json={"code": "VP", "name": "VP Plastics", "cartons": "Yes", "commission_pct": 1}))
        self.assertEqual((made["cartons"], made["commission_pct"]), (True, 1.0))
        for body in ({"commission_pct": 101}, {"commission_pct": -1}, {"commission_pct": "abc"}, {"cartons": "maybe"}):
            with self.subTest(body=body):
                self.assertEqual(self.client.put(f"/api/suppliers/{self.sup['id']}", json=body).status_code, 422)

    def test_commission_board_reads_and_writes_the_suppliers(self):
        self.ok(self.client.put("/api/options/commission", json={"rows": [{"supplier_id": self.sup2["id"], "pct": 3}]}))
        got = {x["id"]: x["commission_pct"] for x in self.ok(self.client.get("/api/suppliers"))}
        self.assertEqual((got[self.sup2["id"]], got[self.sup["id"]]), (3.0, None))

    def test_no_cartons_leaves_the_carton_cost_off(self):
        inv = self.record("6011", {1: 5, 5: 3})
        self.ok(self.client.put(f"/api/costing/invoice/{inv['id']}", json={"carton_price": 50}))
        self.ok(self.client.put(f"/api/suppliers/{self.sup['id']}", json={"cartons": False}))
        rows = {r["item_id"]: r for r in self.ok(self.client.get(f"/api/costing/invoice/{inv['id']}"))["rows"]}
        self.assertEqual(rows[self.i[1]]["carton"], 0.0)                       # Kiran: no cartons
        self.assertAlmostEqual(rows[self.i[5]]["carton"], 3 * 50)              # Hansa: as before
        self.ok(self.client.put("/api/costing/params", json={"carton_price": 50}))
        price = {r["item_id"]: r for r in self.ok(self.client.get(f"/api/prices/costing/{self.buyer['id']}"))["rows"]}
        self.assertFalse(price[self.i[1]]["cartons"])
        self.assertEqual(price[self.i[1]]["estimate"]["carton"], 0.0)
        self.assertGreater(price[self.i[5]]["estimate"]["carton"], 0.0)

    def test_piece_cost_without_cartons(self):
        it = NS(packing=10, type_up=0, boxes_per_container=None, volume=0.0, bg_per_box=0, p_per_box=0,
                sticker_mult=1.0, sticker_round=False, stickers_fixed=0.0, label_spoilage=1.0)
        params = NS(barcode_sheet=0, carton_price=50, transport_fcl=0, other_fcl=0, ex_rate=90, real_rate=90)
        self.assertEqual(calc.piece_cost(1.0, it, params)["carton"], 5.0)
        self.assertEqual(calc.piece_cost(1.0, it, params, cartons=False)["carton"], 0.0)


class Statutory(ApiCase):
    def test_defaults_then_saved(self):
        st = self.ok(self.client.get("/api/options"))["statutory"]
        self.assertEqual((st["pan"], st["gstin"], st["iec"]), ("AVIPS4808H", "27AVIPS4808H1Z8", "AVIPS4808H"))
        self.assertEqual(st["lut_no"], "")
        saved = self.ok(self.client.put("/api/options/statutory", json={"values": {
            "pan": " abcde1234f ", "gstin": "27abcde1234f1z5", "iec": "abcde1234f",
            "lut_no": "AD270326012345X", "lut_date": "2026-04-01", "rcmc_no": "PLEXCONCIL/123", "rcmc_date": "2025-06-01",
            "msme_no": "UDYAM-MH-18-0012345", "junk": "x"}}))["values"]
        self.assertEqual(saved["pan"], "ABCDE1234F")
        self.assertEqual(saved["gstin"], "27ABCDE1234F1Z5")
        self.assertNotIn("junk", saved)
        self.assertEqual(self.ok(self.client.get("/api/options"))["statutory"], saved)

    def test_only_setup_may_change_them(self):
        uid = None
        db = SessionLocal()
        from app.security import hash_password, create_token
        from app.config import settings
        u = models.User(email="p@jaikvin-test.com", password_hash=hash_password("x"), name="P", role="user",
                        status="active", access=["shipment.packing"], email_verified=True, token_version=1)
        db.add(u)
        db.commit()
        uid = u.id
        db.close()
        self.client.cookies.set(settings.cookie_name, create_token(uid, 1))
        self.assertEqual(self.client.put("/api/options/statutory", json={"values": {"pan": "X"}}).status_code, 403)
        self.assertEqual(self.client.get("/api/options").status_code, 200)


class BoxesPerContainer(ApiCase):
    def test_kiran_vp_hansa_start_at_500_oswin_blank(self):
        self.assertEqual(calc.standard_boxes("Kiran"), 500)
        self.assertEqual(calc.standard_boxes("HANSA PLASTIC INDUSTRIES LLP"), 500)
        self.assertEqual(calc.standard_boxes("VP Plastics"), 500)
        self.assertEqual(calc.standard_boxes("VP"), 500)
        self.assertIsNone(calc.standard_boxes("Oswin"))
        self.assertIsNone(calc.standard_boxes("Oswin Plastic Pvt Ltd, VP Plastic"))
        self.assertIsNone(calc.standard_boxes(""))
        osw = self.ok(self.client.post("/api/suppliers", json={"code": "Oswin", "name": "Oswin Plastic Pvt Ltd"}))
        a = self.ok(self.client.post("/api/items", json={"code": "O1", "packing": 10, "supplier_id": osw["id"]}))
        b = self.ok(self.client.post("/api/items", json={"code": "K1", "packing": 10, "supplier_id": self.sup["id"]}))
        c = self.ok(self.client.post("/api/items", json={"code": "K2", "packing": 10, "supplier_id": self.sup["id"],
                                                          "boxes_per_container": 420}))
        self.assertIsNone(a["boxes_per_container"])
        self.assertEqual(b["boxes_per_container"], 500)
        self.assertEqual(c["boxes_per_container"], 420)                        # a figure given stands

    def test_backfill_runs_once(self):
        db = SessionLocal()
        db.query(models.Item).update({models.Item.boxes_per_container: None})
        db.commit()
        db.close()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM settings WHERE key LIKE 'migr_v7120_%'"))
            self.assertEqual(migrate._backfill_standard_boxes(conn), 6)          # Kiran's four, Hansa's two
        db = SessionLocal()
        self.assertEqual({i.boxes_per_container for i in db.query(models.Item).all()}, {500})
        db.query(models.Item).update({models.Item.boxes_per_container: None})
        db.commit()
        db.close()
        with engine.begin() as conn:
            self.assertEqual(migrate._backfill_standard_boxes(conn), 0)          # cleared later stays cleared


class CommissionCarriedOver(ApiCase):
    def run_backfill(self):
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM settings WHERE key LIKE 'migr_v7120_%'"))
            return migrate._backfill_supplier_commission(conn)

    def test_a_saved_board_is_carried_over(self):
        db = SessionLocal()
        db.add(models.Setting(key="supplier_commission", value={"rows": [
            {"supplier_id": self.sup["id"], "pct": 2.0}, {"supplier_id": "gone", "pct": 5}]}))
        db.commit()
        db.close()
        self.assertEqual(self.run_backfill(), 1)
        got = {x["id"]: x["commission_pct"] for x in self.ok(self.client.get("/api/suppliers"))}
        self.assertEqual((got[self.sup["id"]], got[self.sup2["id"]]), (2.0, None))

    def test_a_board_never_saved_was_hansa_at_three(self):
        self.assertEqual(self.run_backfill(), 1)
        got = {x["id"]: x["commission_pct"] for x in self.ok(self.client.get("/api/suppliers"))}
        self.assertEqual((got[self.sup["id"]], got[self.sup2["id"]]), (None, 3.0))
        with engine.begin() as conn:
            self.assertEqual(migrate._backfill_supplier_commission(conn), 0)     # once only
        self.assertTrue(json.dumps(got))
