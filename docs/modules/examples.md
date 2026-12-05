# The examples that show the frames and engineering work

Moved from the `cesium` package's README (CS-932), which now says what the package is for people who install it. The text is unchanged except for the links that the move broke. Paths such as `src/frames` are the ones the notes were first written with.

**Design globe example.** `examples/design-globe/` (in the gallery, "Design
coordinates on the globe") shows why a long design can't be placed rigidly: a
50 km highway in California zone 3 (US survey feet, NAVD88 through GEOID18),
generated twice by setup (rigid and reprojected, with identical tile trees and
vertex order), which the placement switch morphs between, the other placement
ghosted. It opens with two measurements: station 1700+00 against its own true
position (30.586 m apart when rigid, 0.000 m reprojected) and NGS mark HS5109
against the centerline. A scale ladder of sites in seven countries' height
systems (a building, a city block, a port, an airport, a solar farm, a campus
and a 30 km pole line) shows the rigid error growing from 2.6 mm to 18 m, with
its parts (curvature, scale factor, geoid). The measure tool snaps to the
alignment's exact design (server) and to the drawn mesh (client), and every
figure is checked against the generator's exact answers in Checks. It needs
`npm run setup` (the tiles and grids) and the dev server's `/proj-grids/`.

**Frames explorer example.** `examples/frames-explorer/` (in the gallery) opens
on eleven scenarios, each a real problem solved by the frame tree it builds:
Orion's speed in three frames, the Earth turning, the Moon from Sacramento, a
clock on the Moon, a dish tracking Orion, a BIM site, a survey corridor, a
drone, a ship, a robot arm on the pad, and all of them at once. Each one
answers on the globe, states its accuracy and shows how it is checked. The reference-checked stress catalog is on the
Verification tab (`npm run test:data` runs the same catalog).
