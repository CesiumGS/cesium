import type { ApiRow } from "../apiMap.ts";

export default [
  // The orthographic camera (CS-218). fitBounds and the dolly between
  // projections go to @cesium/navigation (CS-1124), which isn't built.
  {
    group: "scene",
    old: [
      "Camera.switchToOrthographicFrustum",
      "Camera.switchToPerspectiveFrustum",
    ],
    nextLabel:
      "`Camera.setOrthographic`; the dolly between the two isn't public yet",
    next: ["projectionFromOrthographicHeight"],
    supporting: ["CameraOrthographic"],
    status: "changed",
    note: "`Camera.setOrthographic` replaces `switchToOrthographicFrustum`: an orthographic projection by its height that fits each view's aspect, as the field of view does. `setOrthographic(undefined)` or setting `fov` goes back to perspective. A dolly that narrows a perspective view into an orthographic one, holding a focus plane's scale, goes in a separate navigation package that isn't built yet.",
  },
  {
    group: "scene",
    old: ["Camera.viewBoundingSphere"],
    nextLabel: "Not public yet: it goes in a separate navigation package",
    status: "absent",
    gap: "later",
    note: "No public way yet to fit a camera to a sphere or a box: it goes in a separate navigation package, with the camera controllers, that isn't built. `Viewer.zoomTo` frames a sphere today.",
    source: "Work item CS-1124, a navigation package",
  },
] satisfies readonly ApiRow[];
