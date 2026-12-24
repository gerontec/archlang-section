"""python -m archlang_roof plan.arch config.json [-o prefix]: the run's design summary as JSON."""
import argparse
import json
import sys

from . import RoofError, roof


def main() -> int:
    a = argparse.ArgumentParser(prog="python -m archlang_roof", description=__doc__)
    a.add_argument("plan")
    a.add_argument("config")
    a.add_argument("-o", "--out")
    a.add_argument("--png", action="store_true")
    a.add_argument("--btlx", action="store_true")
    args = a.parse_args()
    try:
        r = roof(args.plan, args.config, out=args.out, png=args.png, btlx=args.btlx)
    except RoofError as e:
        print(f"archlang-roof: {e}", file=sys.stderr)
        return 1
    d = r.design or {}
    json.dump({"kind": r.kind, "prefix": str(r.prefix), "edges": r.edges or None, "totals": d.get("totals"),
               "maxPoints": r.max_points or None, "warnings": r.warnings}, sys.stdout, ensure_ascii=False, indent=2)
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
