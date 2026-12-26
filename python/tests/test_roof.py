"""Runs against the roof package next door (ARCHLANG_ROOF_CLI defaults to ../roof/src/cli.js)."""
import os
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("ARCHLANG_ROOF_CLI", str(HERE.parent.parent / "roof" / "src" / "cli.js"))
PLAN = HERE.parent.parent / "example" / "haus.arch"

from archlang_roof import RoofError, __version__, roof  # noqa: E402


class RoofTest(unittest.TestCase):
    def test_polygon_auto_design(self):
        r = roof(PLAN, {"polygonRoof": {
            "level": 2, "outline": [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], "edges": "auto",
            "pitch": 40, "eaves": 600, "design": {"sk": 2.0},
        }})
        self.assertEqual(r.kind, "polygon")
        self.assertEqual(r.edges, ["eave", "gable", "eave", "gable"])
        self.assertGreater(r.design["totals"]["Ed"], 0)
        self.assertEqual(r.design["frame"], "simple")  # purlins on posts are the default
        self.assertEqual(len(r.max_points), 4)
        self.assertGreaterEqual(r.max_points[0]["Ed"], r.max_points[1]["Ed"])
        self.assertTrue(r.cut_list())
        self.assertIn("frame.svg", r.files)

    def test_load_delta_mesh_simple(self):
        cfg = {"polygonRoof": {
            "level": 2, "outline": [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], "edges": "auto",
            "pitch": 40, "eaves": 600, "design": {"sk": 2.0, "frame": "ridge"},
        }}
        ridge = roof(PLAN, cfg)
        self.assertEqual(len(ridge.max_points), 2)
        old = roof(PLAN, cfg, simple=True, mesh=True)
        self.assertEqual(old.design["frame"], "simple")
        self.assertEqual(old.load_delta, ridge.load_delta)
        self.assertLess(old.load_delta["max"]["delta"], 0)
        self.assertIn("roof.obj", old.files)
        self.assertIn("delta.csv", old.files)

    def test_ridge_height_and_headroom(self):
        r = roof(PLAN, {"polygonRoof": {
            "level": 2, "outline": [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], "edges": ["eave", "gable", "eave", "gable"],
            "pitch": 45, "eaves": 0, "ridgeHeight": 4600, "design": {"sk": 2.0},
        }})
        self.assertEqual(r.frame["eaves"], 600)  # the ridge comes first: 4600 less 4000 of rise
        self.assertIn("W_RIDGE_HEIGHT", [n["code"] for n in r.warnings])
        self.assertTrue(r.headroom)
        self.assertGreater(r.headroom[0]["clear"], 0)

    def test_versions_agree(self):
        text = (HERE.parent / "pyproject.toml").read_text(encoding="utf-8")
        self.assertIn(f'version = "{__version__}"', text)

    def test_gable_example_config_file(self):
        r = roof(PLAN, HERE.parent.parent / "roof" / "examples" / "haus.roof.json")
        self.assertEqual(r.kind, "gable")
        self.assertTrue(r.members)

    def test_barn_posts(self):
        barn = HERE.parent.parent / "roof" / "examples" / "barn"
        r = roof(barn / "barn.arch", barn / "barn.roof.json")
        self.assertEqual([p["beam"] for p in r.posts], ["ridge beam", "purlin N", "purlin S"])
        self.assertTrue(all(p["ok"] and p["braces"]["ok"] for p in r.posts))
        self.assertIn("posts.svg", r.files)

    def test_refused(self):
        with self.assertRaises(RoofError) as e:
            roof(PLAN, {"polygonRoof": {"pitch": 99}})
        self.assertIn("pitch", str(e.exception))


if __name__ == "__main__":
    unittest.main()
