"""Runs against the roof package next door (ARCHLANG_ROOF_CLI defaults to ../roof/src/cli.js)."""
import os
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("ARCHLANG_ROOF_CLI", str(HERE.parent.parent / "roof" / "src" / "cli.js"))
PLAN = HERE.parent.parent / "example" / "haus.arch"

from archlang_roof import RoofError, roof  # noqa: E402


class RoofTest(unittest.TestCase):
    def test_polygon_auto_design(self):
        r = roof(PLAN, {"polygonRoof": {
            "level": 2, "outline": [[0, 0], [12000, 0], [12000, 8000], [0, 8000]], "edges": "auto",
            "pitch": 40, "eaves": 600, "design": {"sk": 2.0},
        }})
        self.assertEqual(r.kind, "polygon")
        self.assertEqual(r.edges, ["eave", "gable", "eave", "gable"])
        self.assertGreater(r.design["totals"]["Ed"], 0)
        self.assertEqual(len(r.max_points), 2)
        self.assertGreaterEqual(r.max_points[0]["Ed"], r.max_points[1]["Ed"])
        self.assertTrue(r.cut_list())
        self.assertIn("frame.svg", r.files)

    def test_gable_example_config_file(self):
        r = roof(PLAN, HERE.parent.parent / "roof" / "examples" / "haus.roof.json")
        self.assertEqual(r.kind, "gable")
        self.assertTrue(r.members)

    def test_refused(self):
        with self.assertRaises(RoofError) as e:
            roof(PLAN, {"polygonRoof": {"pitch": 99}})
        self.assertIn("pitch", str(e.exception))


if __name__ == "__main__":
    unittest.main()
