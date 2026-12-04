"""V-7.12.3: Setup → Additional settings → Groups & order — one board in place
of the Groups list, the supplier sequence and the item groups.

Items are listed group by group (in the board's order), inside a group sub-group
by sub-group (Oswin's BST pipes, then M/F), then supplier by supplier in the
order set for the group (Kiran, Hansa, VP), then by size and length or A → Z by
code. Every list the API returns and the cartons an invoice numbers follow it."""
import json
import random
from pathlib import Path
from types import SimpleNamespace as NS

from tests import base  # noqa: F401  (pins the environment before app.* loads)
from tests.base import ApiCase
from app import calc

PIPES, HYDRO, PP, NYLON, PACKING = calc.PRODUCT_GROUPS
SEED = json.loads((Path(__file__).parents[1] / "app/data/masters_seed.json").read_text())


def seed_order():
    """The client's whole master in the standard order, with the seed's own suppliers."""
    sups = [NS(id=f"s-{s['code'].lower()}", code=s["code"], name=s["name"]) for s in SEED["suppliers"]]
    by_code = {s.code.lower(): s for s in sups}
    items = []
    for x in SEED["items"]:
        sup = by_code[x["supplier_code"].lower()]
        items.append(NS(**{**x, "supplier_id": sup.id, "product_group": ""}))
    random.Random(5).shuffle(items)
    rank = calc.rank_by(sups, calc.default_layout(sups))
    return sorted(items, key=rank), {s.id: s for s in sups}


class StandardOrder(ApiCase):
    def test_the_board_starts_as_the_client_lists_the_goods(self):
        rows, sups = seed_order()
        group = [calc.item_group(x, sups[x.supplier_id]) for x in rows]
        # 1 · the groups, in the order they print
        runs = [g for i, g in enumerate(group) if i == 0 or group[i - 1] != g]
        self.assertEqual(runs, [PIPES, HYDRO, PP, NYLON])
        # 2 · Oswin's BST pipes, then its M/F ones — each by bore
        pipes = [x for x, g in zip(rows, group) if g == PIPES]
        mf = ["PMF" in x.gd for x in pipes]
        self.assertEqual(mf, sorted(mf))
        for flag in (False, True):
            bores = [calc.bore_mm(x) for x, f in zip(pipes, mf) if f == flag]
            self.assertEqual(bores, sorted(bores))
        tubes = [x.gd for x, g in zip(rows, group) if g == HYDRO]
        self.assertEqual(tubes, ["PFH-1305", "PFH-1310", "PFH-1325", "PFH-1905", "PFH-1910", "PFH-1925"])
        # 3 · PP fittings Kiran, Hansa, VP; nylon Hansa, VP — 4 · each A → Z by code
        for name, want in ((PP, ["Kiran", "hansa", "VPPlastics"]), (NYLON, ["hansa", "VPPlastics"])):
            part = [x for x, g in zip(rows, group) if g == name]
            codes = [sups[x.supplier_id].code for x in part]
            self.assertEqual([c for i, c in enumerate(codes) if i == 0 or codes[i - 1] != c], want, name)
            for code in want:
                gds = [x.gd for x in part if sups[x.supplier_id].code == code]
                self.assertEqual(gds, sorted(gds), code)

    def test_the_labels_then_the_boxes_then_the_tapes_hansa_before_pushpam(self):
        sups = [NS(id="h", code="hansa", name="HANSA PLASTIC"), NS(id="p", code="PH", name="Pushpam Industries"),
                NS(id="z", code="ZZ", name="Another Tapes Co")]
        it = lambda code, desc, sid: NS(code=code, gd=code, description=desc, group="", size="", length="",  # noqa: E731
                                         supplier_id=sid, product_group=PACKING, sticker_rule="")
        items = [it("T1", "SELF ADHESIVE TAPE 48MM", "z"), it("GD3", "CORRUGATED BOX GD3", "p"),
                 it("GD1", "CORRUGATED BOX GD1", "h"), it("L1", "PRINTED PAPER LABEL", "h")]
        rank = calc.rank_by(sups, calc.default_layout(sups))
        self.assertEqual([x.code for x in sorted(items, key=rank)], ["L1", "GD1", "GD3", "T1"])

    def test_an_item_with_no_group_sits_with_its_suppliers_kind(self):
        osw = NS(id="o", code="Oswin", name="Oswin Plastic")
        kir = NS(id="k", code="Kiran", name="Kiran Plastics")
        rank = calc.rank_by([osw, kir], calc.default_layout([osw, kir]))
        pipe = NS(code="PE1524", gd="PE1524", group='15 MM (1/2")', size="15", length="610", description="",
                  supplier_id="o", product_group="", sticker_rule="oswin")
        fitting = NS(code="MFE15", gd="MFE15", group="PP Moulded", size="15", length="", description="",
                     supplier_id="k", product_group="", sticker_rule="pp")
        self.assertLess(rank(pipe), rank(fitting))


class Board(ApiCase):
    def layout(self):
        return self.ok(self.client.get("/api/options"))["group_layout"]

    def codes(self):
        return [i["code"] for i in self.ok(self.client.get("/api/items"))]

    def save(self, groups, moves=None, code=None):
        return self.ok(self.client.put("/api/options/group-layout", json={"groups": groups, "moves": moves or {}}), code)

    def test_the_options_carry_the_board(self):
        board = self.layout()
        self.assertEqual([g["name"] for g in board][:5], calc.PRODUCT_GROUPS)
        pipes = board[0]
        self.assertEqual(pipes["sort"], "size")
        self.assertEqual([(p["name"], p["rest"]) for p in pipes["parts"]], [("BST", True), ("M/F", False)])
        pp = next(g for g in board if g["name"] == PP)
        # Kiran then Hansa: the fixture has no VP.
        self.assertEqual(pp["suppliers"], [self.sup["id"], self.sup2["id"]])
        self.assertEqual(pp["sort"], "code")
        self.assertNotIn("item_sequence", self.ok(self.client.get("/api/options")))

    def test_the_suppliers_order_inside_a_group_decides_the_lists(self):
        self.assertEqual(self.codes(), ["I1", "I2", "I3", "I4", "I5", "I6"])
        board = self.layout()
        for g in board:
            if g["name"] == PP:
                g["suppliers"] = [self.sup2["id"], self.sup["id"]]
        self.save(board)
        self.assertEqual(self.codes(), ["I5", "I6", "I1", "I2", "I3", "I4"])
        # …and an invoice raised now numbers its cartons down that order.
        inv = self.record("JG/9", {1: 2, 5: 3})
        first = {l["item_id"]: l["serial_from"] for l in inv["lines"]}
        self.assertEqual(first[self.i[5]], 1001)
        self.assertEqual(first[self.i[1]], 1004)

    def test_groups_print_in_the_boards_order(self):
        self.ok(self.client.put(f"/api/items/{self.i[6]}", json={"product_group": NYLON}))
        self.assertEqual(self.codes()[-1], "I6")
        board = self.layout()
        nylon = next(g for g in board if g["name"] == NYLON)
        board = [nylon] + [g for g in board if g["name"] != NYLON]
        self.save(board)
        self.assertEqual(self.codes()[0], "I6")
        self.assertEqual(self.ok(self.client.get("/api/options"))["product_groups"][0], NYLON)

    def test_a_sub_group_takes_the_items_its_words_name(self):
        board = self.layout()
        for g in board:
            if g["name"] == PP:
                g["parts"] = [{"id": "x", "name": "Fours", "words": ["gd4"]}, {"id": "rest", "rest": True}]
        out = self.save(board)
        pp = next(g for g in out["groups"] if g["name"] == PP)
        self.assertEqual(pp["parts"][0]["words"], ["GD4"])
        self.assertEqual(self.codes(), ["I4", "I1", "I2", "I3", "I5", "I6"])

    def test_renaming_a_group_renames_its_items_and_keeps_its_layout(self):
        board = self.layout()
        for g in board:
            if g["name"] == PP:
                g.update(name="PP Fittings", was=PP, suppliers=[self.sup2["id"], self.sup["id"]])
        self.save(board)
        items = self.ok(self.client.get("/api/items"))
        self.assertTrue(all(i["product_group"] == "PP Fittings" for i in items))
        self.assertEqual([i["code"] for i in items], ["I5", "I6", "I1", "I2", "I3", "I4"])
        # A group added from the item form's "+" leaves the board as it was.
        names = self.ok(self.client.get("/api/options"))["product_groups"]
        self.ok(self.client.put("/api/options/list/product_groups", json={"values": names + ["Brass"]}))
        board = self.layout()
        self.assertEqual(board[-1]["name"], "Brass")
        pf = next(g for g in board if g["name"] == "PP Fittings")
        self.assertEqual(pf["suppliers"], [self.sup2["id"], self.sup["id"]])

    def test_removing_a_group_can_move_its_items(self):
        board = [g for g in self.layout() if g["name"] != PP]
        self.save(board, moves={PP: NYLON})
        items = self.ok(self.client.get("/api/items"))
        self.assertTrue(all(i["product_group"] == NYLON for i in items))
        self.assertNotIn(PP, self.ok(self.client.get("/api/options"))["product_groups"])

    def test_removed_without_a_move_its_items_keep_it_and_go_last(self):
        self.ok(self.client.put(f"/api/items/{self.i[1]}", json={"product_group": NYLON}))
        board = [g for g in self.layout() if g["name"] != NYLON]
        self.save(board)
        mine = next(i for i in self.ok(self.client.get("/api/items")) if i["id"] == self.i[1])
        self.assertEqual(mine["product_group"], NYLON)
        self.assertEqual(self.codes()[-1], "I1")

    def test_what_the_board_refuses_or_cleans(self):
        board = self.layout()
        self.save(board + [{"name": " "}], code=400)
        self.save(board + [{"name": board[0]["name"].upper()}], code=400)
        board[2]["suppliers"] = ["nobody", self.sup["id"]]
        board[2]["sort"] = "sideways"
        board[2]["parts"] = [{"name": "Empty", "words": [" "]}]
        out = self.save(board)
        g = out["groups"][2]
        self.assertEqual(g["suppliers"], [self.sup["id"]])
        self.assertEqual(g["sort"], "code")
        self.assertEqual(g["parts"], [{"id": "rest", "name": "", "rest": True, "words": []}])

    def test_only_setup_items_may_change_it(self):
        self.sign_out_and_in(["setup.parties"])
        self.ok(self.client.put("/api/options/group-layout", json={"groups": []}), 403)

    def sign_out_and_in(self, access):
        from app.config import settings
        from app.security import create_token, hash_password
        from tests.base import SessionLocal, models
        db = SessionLocal()
        u = models.User(email="p@jaikvin-test.com", password_hash=hash_password("x"), name="P", role="user",
                        status="active", access=access, email_verified=True, token_version=1)
        db.add(u)
        db.commit()
        self.client.cookies.set(settings.cookie_name, create_token(u.id, 1))
        db.close()
