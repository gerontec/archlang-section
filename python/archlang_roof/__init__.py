"""archlang-roof for Python: a thin wrapper round the npm package of the same name.

The roof is computed by the Node tool (``npx archlang-roof``); this module writes the config, runs it
and reads what it wrote back into Python objects. Nothing is computed twice, so the results are the
npm version's. Needs Node.js (>= 20) on the PATH.

    from archlang_roof import roof
    r = roof("haus.arch", {"polygonRoof": {"pitch": 45, "eaves": 800, "design": {"snow": {"zone": "3", "altitude": 705}}}})
    r.design["totals"]           # {'G': ..., 'S': ..., 'Ed': ...}
    for p in r.max_points: print(p["under"], p["Ed"], p.get("warning"))
    r.load_delta["max"]          # {'old': ..., 'modern': ..., 'delta': ...}: purlins on posts against glulam ridge beams

Which tool runs: ``cli=`` if given, else the environment variable ARCHLANG_ROOF_CLI (a path to
``src/cli.js`` or a command), else ``archlang-roof`` on the PATH, else ``npx --yes archlang-roof@<version>``.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

__all__ = ["roof", "Roof", "RoofError", "NPM_VERSION", "__version__"]
__version__ = "0.19.0"
#: the npm version npx fetches when nothing else is installed
NPM_VERSION = "0.19.0"


class RoofError(RuntimeError):
    """The tool refused the plan or the config; ``stderr`` holds its message."""

    def __init__(self, message: str, stderr: str = "", returncode: int | None = None):
        super().__init__(message)
        self.stderr = stderr
        self.returncode = returncode


@dataclass
class Roof:
    """What one run wrote. ``frame`` is ``<prefix>.frame.json`` as a dict; ``files`` every file by suffix."""

    frame: dict[str, Any]
    prefix: Path
    files: dict[str, Path] = field(default_factory=dict)
    stdout: str = ""

    @property
    def kind(self) -> str:
        """``polygon``, ``leanTo`` or ``gable``."""
        if self.frame.get("type") == "polygon":
            return "polygon"
        if "leanTo" in self.frame or self.frame.get("type") == "leanTo":
            return "leanTo"
        return "gable"

    @property
    def notes(self) -> list[dict[str, str]]:
        return self.frame.get("notes", [])

    @property
    def warnings(self) -> list[dict[str, str]]:
        """Notes whose code starts with ``W_``."""
        return [n for n in self.notes if n.get("code", "").startswith("W_")]

    @property
    def design(self) -> dict[str, Any] | None:
        return self.frame.get("design")

    @property
    def members(self) -> list[dict[str, Any]]:
        return self.frame.get("members", [])

    @property
    def max_points(self) -> list[dict[str, Any]]:
        """Polygon roof: the largest point loads (``design.maxPoints``), largest first."""
        return (self.design or {}).get("maxPoints", [])

    @property
    def headroom(self) -> list[dict[str, Any]]:
        """Polygon roof: clear height (mm) at the lowest edge of each attic room: ``room``, ``clear``, ``at``."""
        return self.frame.get("headroom", [])

    @property
    def posts(self) -> list[dict[str, Any]]:
        """The posts. Gable roof with ``design.posts``: per beam its posts and head braces (section, height, loads).
        Polygon roof on purlins: one entry per post (``at``, ``section``, ``height``, ``Ed``, ``stands``). Else []."""
        posts = (self.design or {}).get("posts") or []
        return posts.get("lines", []) if isinstance(posts, dict) else posts

    @property
    def passages(self) -> list[dict[str, Any]]:
        """Polygon roof on purlins: the drive-throughs between two gates (``width``, ``clear`` height, ``blocked``); else []."""
        return (self.design or {}).get("passages") or []

    @property
    def load_delta(self) -> dict[str, Any] | None:
        """Polygon roof: the load points of purlins on posts against glulam ridge beams (``design.delta``), kN."""
        return (self.design or {}).get("delta")

    @property
    def edges(self) -> list[str]:
        """Polygon roof: ``eave`` / ``gable`` per outline edge (the ones taken with ``"auto"``)."""
        return [e["kind"] for e in self.frame.get("edges", [])]

    def cut_list(self) -> list[dict[str, str]]:
        """``<prefix>.cutlist.csv`` as rows."""
        import csv

        p = self.files.get("cutlist.csv")
        if not p:
            return []
        with open(p, newline="", encoding="utf-8") as f:
            return list(csv.DictReader(f))


def _message(text: str) -> str:
    """The error line out of Node's output (``Error: …``), not its stack or version line."""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    for ln in lines:
        m = re.match(r"^(?:Uncaught )?(?:\w*Error): (.*)$", ln)
        if m:
            return m.group(1)
    rest = [ln for ln in lines if not ln.startswith(("at ", "Node.js v", "^", "throw "))]
    return rest[-1] if rest else ""


def _command(cli: str | os.PathLike | None) -> list[str]:
    c = cli if cli is not None else os.environ.get("ARCHLANG_ROOF_CLI")
    if c:
        c = str(c)
        if c.endswith((".js", ".mjs")):
            return [shutil.which("node") or "node", c]
        return shlex.split(c)
    exe = shutil.which("archlang-roof")
    if exe:
        return [exe]
    npx = shutil.which("npx")
    if not npx:
        raise RoofError("Neither archlang-roof nor npx found: install Node.js, or `npm install -g archlang-roof`.")
    return [npx, "--yes", f"archlang-roof@{NPM_VERSION}"]


def roof(
    plan: str | os.PathLike,
    config: dict[str, Any] | str | os.PathLike,
    *,
    out: str | os.PathLike | None = None,
    png: bool = False,
    btlx: bool = False,
    mesh: bool = False,
    simple: bool = False,
    design: bool = True,
    scale: int | None = None,
    dormer: str | None = None,
    dormer_type: str | None = None,
    cli: str | os.PathLike | None = None,
    timeout: float = 600,
) -> Roof:
    """Run archlang-roof on ``plan`` with ``config`` (a dict, or a path to a JSON file).

    ``out`` is the prefix of the files written (``out/haus``); without it they go to a new temporary
    folder, which is not deleted: ``Roof.prefix`` says where.
    The other arguments are the command line's (``--png``, ``--btlx``, ``--mesh``, ``--simple``,
    ``--no-design``, ``--scale``, ``--dormer``, ``--dormer-type``). Raises RoofError when the tool stops with an error.
    """
    plan = Path(plan).resolve()
    if not plan.is_file():
        raise RoofError(f"no plan at {plan}")
    work = Path(tempfile.mkdtemp(prefix="archlang-roof-"))
    if isinstance(config, dict):
        cfg_path = work / "roof.json"
        cfg_path.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        cfg_path = Path(config).resolve()
    prefix = Path(out).resolve() if out else work / plan.stem
    prefix.parent.mkdir(parents=True, exist_ok=True)

    cmd = [*_command(cli), str(plan), "--config", str(cfg_path), "-o", str(prefix)]
    if png:
        cmd.append("--png")
    if btlx:
        cmd.append("--btlx")
    if mesh:
        cmd.append("--mesh")
    if simple:
        cmd.append("--simple")
    if not design:
        cmd.append("--no-design")
    if scale:
        cmd += ["--scale", str(scale)]
    if dormer:
        cmd += ["--dormer", dormer]
    if dormer_type:
        cmd += ["--dormer-type", dormer_type]

    p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if p.returncode != 0:
        raise RoofError(_message(p.stderr or p.stdout) or f"archlang-roof exited with {p.returncode}", p.stderr, p.returncode)

    frame_path = Path(str(prefix) + ".frame.json")
    if not frame_path.is_file():
        raise RoofError(f"archlang-roof wrote no {frame_path.name}", p.stderr, p.returncode)
    files = {f.name[len(prefix.name) + 1:]: f for f in prefix.parent.glob(prefix.name + ".*")}
    return Roof(frame=json.loads(frame_path.read_text(encoding="utf-8")), prefix=prefix, files=files, stdout=p.stdout)
