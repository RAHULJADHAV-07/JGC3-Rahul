"""V-7.12.2: Setup → Additional settings → Groups — the editable list of what
the goods are (PP Extruded Pipes – BST, M/F, Hydro Tubes (PFH), PP Moulded
Fittings, Nylon Moulded Fittings, Printed Paper Labels, Corrugated Boxes, Self
Adhesive Tapes) — picked on every item, its supplier's by default, and given
once to every item already on file."""
from sqlalchemy import text

from tests.base import ApiCase
from app import calc, migrate
from app.database import engine

PIPES, HYDRO, PP, NYLON, PACKING = calc.PRODUCT_GROUPS


class Defaults(ApiCase):
    def test_a_supplier_range_starts_in_its_group(self):
        cases = [
            (("Oswin Oswin Plastic Pvt Ltd", '25 MM (1")', "PP2508", "oswin"), PIPES),
            (("Oswin Oswin Plastic Pvt Ltd", "PP PIPES M/F THREADED", "PMF2006", "oswin"), PIPES),
            (("Oswin Oswin Plastic Pvt Ltd", "PP PLAIN PIPES", "PEL-153", "oswin"), PIPES),
            (("Oswin Oswin Plastic Pvt Ltd", "HYDRO TUBES", "PFH-1305", "oswin"), HYDRO),
            (("Kiran Kiran Plastics", "PP Moulded", "MFE15", "pp"), PP),
            (("VPPlastics VP Plastics", "PP Moulded", "X", "pp"), PP),
            (("VPPlastics VP Plastics", "GRN Range", "X", "grn"), NYLON),
            (("hansa HANSA PLASTIC INDUSTRIES LLP", "GRN Range", "X", "grn"), NYLON),
            (("hansa HANSA PLASTIC INDUSTRIES LLP", "", "X", "pp"), PP),
            (("Any", "CORRUGATED BOXES", "GD100", "pp"), PACKING),
            (("", "", "X", ""), ""),
        ]
        for args, want in cases:
            with self.subTest(args=args):
                self.assertEqual(calc.default_product_group(*args), want)

    def test_the_list_starts_with_the_five_and_what_items_hold(self):
        groups = self.ok(self.client.get("/api/options"))["product_groups"]
        self.assertEqual(groups[:5], calc.PRODUCT_GROUPS)
        self.assertEqual(self.ok(self.client.get("/api/options"))["labels"]["product_groups"], "Groups")

    def test_a_new_item_takes_its_suppliers_group_unless_one_is_picked(self):
        # The fixture's suppliers are Kiran and Hansa: their items are PP Moulded Fittings.
        items = self.ok(self.client.get("/api/items"))
        self.assertTrue(all(i["product_group"] == PP for i in items))
        nylon = self.ok(self.client.post("/api/items", json={
            "code": "N1", "gd": "N1", "packing": 10, "supplier_id": self.sup2["id"], "sticker_rule": "grn"}), 201)
        self.assertEqual(nylon["product_group"], NYLON)
        picked = self.ok(self.client.post("/api/items", json={
            "code": "N2", "gd": "N2", "packing": 10, "supplier_id": self.sup["id"], "product_group": HYDRO}), 201)
        self.assertEqual(picked["product_group"], HYDRO)
        # Changed on the item: it stays changed.
        out = self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"product_group": NYLON}))
        self.assertEqual(out["product_group"], NYLON)

    def test_the_items_page_counts_and_filters_by_group(self):
        self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"product_group": NYLON}))
        counts = {g["group"]: g["count"] for g in self.ok(self.client.get("/api/items/groups"))}
        self.assertEqual(counts, {PP: 5, NYLON: 1})
        only = self.ok(self.client.get("/api/items", params={"group": NYLON}))
        self.assertEqual([i["id"] for i in only], [self.i[1]])
        found = self.ok(self.client.get("/api/items", params={"q": "nylon moulded"}))
        self.assertEqual([i["id"] for i in found], [self.i[1]])


class Backfill(ApiCase):
    def test_items_on_file_are_given_their_suppliers_group_once(self):
        with engine.begin() as conn:
            conn.execute(text("UPDATE items SET product_group = NULL"))
            conn.execute(text("UPDATE items SET sticker_rule = 'grn', \"group\" = 'GRN Range' WHERE code = 'I5'"))
        migrate.run_migrations()
        got = {i["code"]: i["product_group"] for i in self.ok(self.client.get("/api/items"))}
        self.assertEqual(got["I1"], PP)
        self.assertEqual(got["I5"], NYLON)
        # Once: a Group cleared afterwards is left as it is.
        with engine.begin() as conn:
            conn.execute(text("UPDATE items SET product_group = '' WHERE code = 'I1'"))
        migrate.run_migrations()
        got = {i["code"]: i["product_group"] for i in self.ok(self.client.get("/api/items"))}
        self.assertEqual(got["I1"], "")
