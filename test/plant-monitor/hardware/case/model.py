"""Case for the plant monitor. Makes model.stl. Needs build123d."""
import sys
from build123d import *

STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 3
W, D, H, WALL = 38, 22, 62, 2

with BuildPart() as case:
    Box(W, D, H)
    fillet(case.edges().filter_by(Axis.Z), 5)
    with Locations((0, WALL, 0)):  # hollow, open at the back
        Box(W - 2 * WALL, D, H - 2 * WALL, mode=Mode.SUBTRACT)
    if STEP >= 2:  # stake that goes in the soil
        with BuildSketch(Plane.XY.offset(-H / 2)):
            Rectangle(14, 5)
        with BuildSketch(Plane.XY.offset(-H / 2 - 55)):
            Rectangle(3, 2)
        loft()
    if STEP >= 3:  # vent slots and a hole for the light
        with BuildSketch(Plane.XZ.offset(D / 2)):
            with Locations((0, 6), (0, 12), (0, 18)):
                SlotOverall(18, 2.4)
            with Locations((0, -14)):
                Circle(2.5)
        extrude(amount=-6, mode=Mode.SUBTRACT)

export_stl(case.part, sys.argv[2] if len(sys.argv) > 2 else "model.stl", tolerance=0.08, angular_tolerance=0.3)
