declare const container: HTMLElement;
declare const yourIonToken: string;
// ---
import { Viewer } from "cesium/ui";
import { ionProfile } from "cesium/ion";

// A globe with ion's imagery and controls, in one call.
const viewer = await Viewer.create(container, {
  content: ionProfile({ token: yourIonToken }),
});
// --- end
export { viewer };
