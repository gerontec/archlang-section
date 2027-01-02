#!/bin/sh
# The way to a planner's program and back, with FreeCAD as that program.
# Needs archlang-ifc (npm, with its Python packages) and FreeCAD: FREECADCMD="/path/to/FreeCAD.AppImage freecadcmd" sh run.sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
freecad=${FREECADCMD:-freecadcmd}
ifc=${ARCHLANG_IFC:-archlang-ifc}
export FREECAD_QT_QPA_PLATFORM=offscreen APPIMAGE_EXTRACT_AND_RUN=1  # an AppImage also runs without FUSE
mkdir -p out
cd out
curl -sfLO https://raw.githubusercontent.com/ChanMeng666/archlang/main/examples/two-storey.arch
$ifc export two-storey.arch -o two-storey.ifc --lang en
IFC=two-storey.ifc $freecad "$here/house_in.py" </dev/null | grep FREECAD
OUT=plumber.ifc $freecad "$here/pipes_out.py" </dev/null >/dev/null
$ifc import plumber.ifc --services plumber.jsonl --lang en
# FreeCAD's file does not carry the plan's storey numbers, so its only storey is read as 0; this plan starts at 1
sed 's/"level": 0/"level": 1/' plumber.jsonl > plumber1.jsonl
$ifc check two-storey.arch plumber1.jsonl --lang en || echo "exit $? (two openings are missing, as intended)"
