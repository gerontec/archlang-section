#!/bin/bash
# Build the GLBs for Blender: Haus without the Haus Nord placements (archlang-3d V-GEO-02 when joined),
# Haus Nord EG and OG each standalone. Run on the dell in ~/bonsai-mcp/config.
set -e
cd ~/bonsai-mcp/config
B="node $HOME/archlang-3dfix/packages/archlang-3d/dist/cli.js build"
sed '/^ *place nord() as nord/d; /^ *place nord_eg() as nord_eg/d; /^ *import "haus_nord/d' haus.arch > haus_only.arch
$B haus_only.arch -o haus.glb --doors plan
$B haus_nord_eg.arch -o nord_eg.glb --doors plan
$B haus_nord.arch -o nord_og.glb --doors plan
