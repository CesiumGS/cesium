declare const container: HTMLElement;
declare const yourIonToken: string;
// ---
import { Viewer } from "cesium/ui";
import { ionProfile } from "cesium/ion";

// ion's imagery comes with its content profile.
// Terrain is asked for by name.
const viewer = await Viewer.create(container, {
  content: ionProfile({ token: yourIonToken }),
  globe: "terrain",
});
// --- end
export { viewer };
