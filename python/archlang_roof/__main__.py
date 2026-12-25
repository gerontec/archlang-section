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
    a.add_argument("--mesh", action="store_true", help="polygon roof: also write the roof as one closed solid (.roof.obj)")
    a.add_argument("--simple", action="store_true", help="polygon roof: purlins on posts, even if the config says \"ridge\"")
    args = a.parse_args()
    try:
        r = roof(args.plan, args.config, out=args.out, png=args.png, btlx=args.btlx, mesh=args.mesh, simple=args.simple)
    except RoofError as e:
        print(f"archlang-roof: {e}", file=sys.stderr)
        return 1
    d = r.design or {}
    json.dump({"kind": r.kind, "prefix": str(r.prefix), "edges": r.edges or None, "totals": d.get("totals"),
               "maxPoints": r.max_points or None,
               "loadDelta": {k: r.load_delta[k] for k in ("max", "count", "groups", "sum")} if r.load_delta else None,
               "warnings": r.warnings}, sys.stdout, ensure_ascii=False, indent=2)
    print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
