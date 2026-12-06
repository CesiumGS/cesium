/**
 * Every outside source the handbook cites, in one place. To refresh a fact:
 * read the page, update what cites it, set `checked` to today. The page marks
 * a source for rechecking once `checked` is older than `STALE_AFTER_DAYS`.
 *
 * `pageDate` is what the page itself states, if anything. `note` records what
 * couldn't be read, so a gap stays visible rather than being filled from
 * memory.
 */
export interface Source {
  readonly short: string;
  readonly title: string;
  readonly url: string;
  readonly pageDate?: string;
  readonly checked: string;
  readonly note?: string;
}

export const STALE_AFTER_DAYS = 90;

/**
 * Global browser usage with WebGPU, from Can I use with StatCounter, read
 * 2026-11-08: 86.83% full plus 1.80% partial (Safari on macOS). It is not the
 * only way to count: the data file read on 2026-11-13 (`caniuseData`) also
 * has Firefox desktop's 1.52% as partial, 3.32% in all, which would make
 * 90.15%. The handbook shows the share without WebGPU as a range
 * (`caniuseData` against `surveyR1`), never from this constant alone.
 */
export const WEBGPU_USAGE = "88.63%";

export const SOURCES = {
  impl: {
    short: "gpuweb implementation status",
    title: "gpuweb wiki: Implementation Status",
    url: "https://github.com/gpuweb/gpuweb/wiki/Implementation-Status",
    pageDate: "edited 2 Oct 2026",
    checked: "2026-11-08",
  },
  caniuse: {
    short: "Can I use",
    title: "Can I use: WebGPU",
    url: "https://caniuse.com/webgpu",
    pageDate: "StatCounter usage for October 2026",
    checked: "2026-11-08",
  },
  caniuseData: {
    short: "Can I use data file",
    title: "Fyrd/caniuse: data.json (the data behind Can I use)",
    url: "https://github.com/Fyrd/caniuse",
    pageDate: "file updated 2026-11-11 05:48 UTC; no StatCounter month stated",
    checked: "2026-11-13",
    note: "Read for the WebGL 2 browser research note (CS-43), whose figures this page takes. The file itself wasn't opened again for the handbook.",
  },
  surveyR1: {
    short: "Web3D Survey, 13 Nov",
    title: "Web3D Survey: WebGPU",
    url: "https://web3dsurvey.com/webgpu",
    checked: "2026-11-13",
    note: "The page was re-opened: 81.86% of reports had a working adapter. The 18.14% without is that figure subtracted from 100%, not one the page gives. It states no date or period. Platform and extension tables are from the CS-43 research note.",
  },
  firefox159: {
    short: "Firefox 159 notes",
    title: "MDN: Firefox 159 release notes",
    url: "https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/159",
    checked: "2026-11-13",
    note: "Read for the WebGL 2 browser research note (CS-43), which records that 159 added EXT_clip_control. Not opened again for the handbook.",
  },
  mdn: {
    short: "MDN",
    title: "MDN: WebGPU API",
    url: "https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API",
    checked: "2026-11-08",
    note: "The Baseline banner was read. The compatibility table loads separately and wasn't.",
  },
  survey: {
    short: "Web3D Survey",
    title: "Web3D Survey: WebGPU",
    url: "https://web3dsurvey.com/webgpu",
    checked: "2026-11-08",
    note: "The page states no survey date or period.",
  },
  webgpu: {
    short: "W3C WebGPU",
    title: "WebGPU, W3C Candidate Recommendation Draft",
    url: "https://www.w3.org/TR/webgpu/",
    pageDate: "15 Sep 2026",
    checked: "2026-11-08",
  },
  wgsl: {
    short: "W3C WGSL",
    title: "WGSL, W3C Candidate Recommendation Draft",
    url: "https://www.w3.org/TR/WGSL/",
    pageDate: "6 Nov 2026",
    checked: "2026-11-08",
  },
  proposals: {
    short: "gpuweb proposals",
    title: "gpuweb: proposals index",
    url: "https://github.com/gpuweb/gpuweb/tree/main/proposals",
    checked: "2026-11-08",
  },
  bindless: {
    short: "bindless proposal",
    title: "gpuweb: bindless proposal",
    url: "https://github.com/gpuweb/gpuweb/blob/main/proposals/bindless.md",
    pageDate: "created 13 Oct 2025, status Draft",
    checked: "2026-11-08",
  },
  chrome: {
    short: "What's New in WebGPU",
    title: "Chrome for Developers: What's New in WebGPU",
    url: "https://developer.chrome.com/docs/web-platform/webgpu/news",
    pageDate: "newest entry covers Chrome 155 and 156",
    checked: "2026-11-08",
  },
  tiles: {
    short: "3D Tiles repository",
    title: "CesiumGS/3d-tiles: version history",
    url: "https://github.com/CesiumGS/3d-tiles",
    checked: "2026-11-08",
  },
  tiles2Draft: {
    short: "3D Tiles 2.0 draft",
    title: "CesiumGS/3d-tiles: branch draft-2.0, pull request #876",
    url: "https://github.com/CesiumGS/3d-tiles/pull/876",
    pageDate:
      "open; branch's last commit c3d0e05, 4 Dec 2026; public RFC draft 22-025r6 submitted 2 Sep 2026",
    checked: "2026-12-05",
    note: "A draft, not an OGC standard. next/2.0/CHANGES.md: 2.0 'hasn't been released yet'; a tileset 'is now a glTF 2.1 asset with the 3DTILES_tileset extension'; 3DTILES_content_conditional 'is replaced by' EXT_node_visibility_conditions; 'Multiple contents is no longer part of the core schema'; implicit tiling allows tile and content properties as URI template variables (content/{level}/{tileId}/{timestamp}.glb). In 3DTILES_tileset, 'Tiles are represented as nodes in the glTF node hierarchy', so a tag on a tile's node gates its subtree. The RFC's section 8.2.3: 'untagged tiles are treated as unconditional', and clients select content 'by evaluating these tags against a selection expression supplied at runtime', whose syntax no document defines. The draft says 1.1 tilesets 'are not valid 3D Tiles 2.0 tilesets'; OGC's work item (ogcTiles2WorkItem) says they conform except for asset.version.",
  },
  ogcTiles2WorkItem: {
    short: "OGC 3D Tiles 2.0 work item",
    title:
      "OGC: public comment on the proposed 3D Tiles 2.0 Community Standard work item",
    url: "https://www.ogc.org/requests/ogc-seeks-public-comment-on-proposed-3d-tiles-2-0-community-standard-work-item/",
    pageDate: "comments 30 Jun to 23 Jul 2026",
    checked: "2026-12-05",
    note: "Primary scope 'Baselining on glTF 2.1'; secondary scope includes 'Time-dynamic 3D Tiles' and 'Voxel support'. OGC's standard page (https://www.ogc.org/standards/3DTiles) still lists 1.1 (22-025r4) as the newest version.",
  },
  nodeVisibilityConditions: {
    short: "EXT_node_visibility_conditions",
    title: "CesiumGS/glTF, branch 3d-tiles-2.0: EXT_node_visibility_conditions",
    url: "https://github.com/CesiumGS/glTF/tree/3d-tiles-2.0/extensions/2.1/Vendor/EXT_node_visibility_conditions",
    pageDate: "status Draft",
    checked: "2026-12-05",
    note: "3D Tiles 2.0's conditional content. It extends KHR_node_visibility: top-level dimensions, each a name and a domain of every value; a node's conditions give one value per dimension. It 'only defines the structure for the conditions, but not their interpretation'; a common implementation tests equality with one chosen value per domain. A client without it uses the authored visible flag. Time has no type: the example's domain is date strings.",
  },
  tilesContentConditional: {
    short: "3DTILES_content_conditional",
    title: "CesiumGS/3d-tiles #834: 3DTILES_content_conditional",
    url: "https://github.com/CesiumGS/3d-tiles/pull/834",
    pageDate: "open, status Draft",
    checked: "2026-12-05",
    note: "The 1.1-era draft 2.0 replaces: conditionalContents with a uri and keys, under tileset dimensions. Its author on the review: several matches all display, none displays nothing, and 'There is no default active content'. CesiumJS's pull request #12977 (open) implements it behind an experimental predicate; cesium-native reads and writes it (v0.62.0), v0.67.0 (1 Dec 2026) adds a per-view ViewStateVisibilityDelegate 'for conditional control over whether to display a tile's content', and EXT_node_visibility_conditions is its open issue #1071.",
  },
  tilesTimeDynamic: {
    short: "3DTILES_time_dynamic",
    title: "CesiumGS/3d-tiles #817: 3DTILES_time_dynamic, and issue #102",
    url: "https://github.com/CesiumGS/3d-tiles/pull/817",
    pageDate: "closed, not merged; issue #102 open since 2016",
    checked: "2026-12-05",
    note: "The only draft with intervals: CONTENT_TIMESTAMP_START (inclusive) and CONTENT_TIMESTAMP_STOP (exclusive) as UTC ISO 8601 strings. Issue #102 (https://github.com/CesiumGS/3d-tiles/issues/102) tracks time-dynamic 3D Tiles; the later drafts moved from time to general dimensions with discrete keys.",
  },
  crsSource: {
    short: "EXT_geospatial_crs_source",
    title: "CesiumGS/glTF #131: Add EXT_geospatial_crs_source",
    url: "https://github.com/CesiumGS/glTF/pull/131",
    pageDate: "open, opened 1 Sep 2026",
    checked: "2026-11-08",
  },
  ifc: {
    short: "IFC 4.3 documentation",
    title: "buildingSMART: IFC 4.3, IfcMapConversion",
    url: "https://ifc43-docs.standards.buildingsmart.org/IFC/RELEASE/IFC4x3/HTML/lexical/IfcMapConversion.htm",
    checked: "2026-11-08",
    note: "The IfcAlignment and IfcMapConversionScaled pages answered 403 when read. Their use here rests on the plan's own research.",
  },
  chrome146: {
    short: "What's New in WebGPU, Chrome 146",
    title: "Chrome for Developers: What's New in WebGPU (Chrome 146)",
    url: "https://developer.chrome.com/blog/new-in-webgpu-146",
    pageDate: "25 Feb 2026",
    checked: "2026-11-08",
    note: "The posts for Chrome 147 to 156 were read too, and none mentions compatibility mode. A post for 157 doesn't exist yet.",
  },
  chrome136: {
    short: "What's New in WebGPU, Chrome 136",
    title: "Chrome for Developers: What's New in WebGPU (Chrome 136)",
    url: "https://developer.chrome.com/blog/new-in-webgpu-136",
    pageDate: "23 Apr 2025",
    checked: "2026-11-08",
  },
  compatLesson: {
    short: "WebGPU Fundamentals",
    title: "WebGPU Fundamentals: Compatibility Mode",
    url: "https://webgpufundamentals.org/webgpu/lessons/webgpu-compatibility-mode.html",
    pageDate: "a note dated 23 Feb 2026",
    checked: "2026-11-08",
  },
  compatProposal: {
    short: "compatibility mode proposal",
    title: "gpuweb: Compatibility Mode proposal",
    url: "https://github.com/gpuweb/gpuweb/blob/main/proposals/compatibility-mode.md",
    pageDate: "created 10 Oct 2023, status Merged",
    checked: "2026-11-08",
  },
  compatIntent: {
    short: "Intent to Ship",
    title: "blink-dev: Intent to Ship: WebGPU Compatibility mode",
    url: "https://groups.google.com/a/chromium.org/g/Blink-dev/c/N3RlLGCOTJ4",
    pageDate: "13 Jan 2026",
    checked: "2026-11-08",
    note: "Its Windows figure gives no source or date. Its Android figure cites Android's dashboards.",
  },
  blocklist: {
    short: "Chromium's WebGPU blocklist",
    title: "Chromium source: webgpu_blocklist_impl.cc",
    url: "https://chromium.googlesource.com/chromium/src/+/main/gpu/config/webgpu_blocklist_impl.cc",
    pageDate: "the main branch as read",
    checked: "2026-11-08",
  },
  dawn: {
    short: "Dawn's support page",
    title: "Dawn: docs/support.md",
    url: "https://github.com/google/dawn/blob/main/docs/support.md",
    checked: "2026-11-08",
  },
  webgl2Usage: {
    short: "Can I use, WebGL 2",
    title: "Can I use: WebGL 2.0",
    url: "https://caniuse.com/webgl2",
    pageDate: "StatCounter usage for October 2026",
    checked: "2026-11-08",
  },
  webgl2Survey: {
    short: "Web3D Survey, WebGL 2",
    title: "Web3D Survey: WebGL 2",
    url: "https://web3dsurvey.com/webgl2",
    checked: "2026-11-08",
    note: "The page states no survey date or period.",
  },
  surveyCore: {
    short: "Web3D Survey, core features",
    title: "Web3D Survey: core-features-and-limits",
    url: "https://web3dsurvey.com/webgpu/features/core-features-and-limits",
    checked: "2026-11-08",
    note: "The page states no survey date or period.",
  },
  swiftshader: {
    short: "Chromium's SwiftShader page",
    title: "Chromium docs: gpu/swiftshader.md",
    url: "https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md",
    checked: "2026-11-08",
    note: "It covers WebGL, not WebGPU, and gives no removal date.",
  },
  azure: {
    short: "Azure Virtual Desktop docs",
    title: "Microsoft Learn: Enable GPU acceleration for Azure Virtual Desktop",
    url: "https://learn.microsoft.com/en-us/azure/virtual-desktop/graphics-enable-gpu-acceleration",
    pageDate: "updated 29 Aug 2025",
    checked: "2026-11-08",
  },
  ec2Thread: {
    short: "graphics-dev thread",
    title: "graphics-dev: WebGPU on Amazon EC2 Windows Server 2022",
    url: "https://groups.google.com/a/chromium.org/g/graphics-dev/c/GCDQ13K5Drg",
    pageDate: "9 to 15 May 2024",
    checked: "2026-11-08",
    note: "Chrome 124. The thread as read shows no resolution.",
  },
  unattendedThread: {
    short: "blink-dev thread",
    title: "blink-dev: WebGPU on EC2 Windows, requestAdapter failed",
    url: "https://groups.google.com/a/chromium.org/g/blink-dev/c/znkFeiQ2ijQ",
    pageDate: "23 Jul 2024",
    checked: "2026-11-08",
    note: "One user's report.",
  },
  cisa: {
    short: "CISA BOD 26-04",
    title: "CISA: Binding Operational Directive 26-04",
    url: "https://www.cisa.gov/news-events/directives/bod-26-04-prioritizing-security-updates-based-risk",
    pageDate: "10 Jun 2026",
    checked: "2026-11-08",
    note: "Its table of remediation times is an image, so those times aren't quoted here.",
  },
  extendedStable: {
    short: "Chrome release channels",
    title: "Chrome Enterprise help: Extended Stable",
    url: "https://support.google.com/chrome/a/answer/16942104",
    checked: "2026-11-08",
    note: "The page states no date.",
  },
  stig: {
    short: "Chrome STIG V2R11",
    title:
      "Google Chrome Current Windows STIG, V2R11, as listed by cyber.trackr.live",
    url: "https://cyber.trackr.live/scap/Google_Chrome_Current_Windows_STIG_SCAP_Benchmark/2/11",
    pageDate: "15 May 2025",
    checked: "2026-11-08",
    note: "A third party's listing. Rule titles were read, not each rule's full text. No later release was looked for.",
  },
  disable3d: {
    short: "Edge policy Disable3DAPIs",
    title: "Microsoft Learn: Disable3DAPIs",
    url: "https://learn.microsoft.com/en-us/deployedge/microsoft-edge-browser-policies/disable3dapis",
    pageDate: "updated 3 Nov 2026",
    checked: "2026-11-08",
  },
  troubleshooting: {
    short: "Chrome's WebGPU troubleshooting",
    title: "Chrome for Developers: WebGPU troubleshooting tips",
    url: "https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips",
    pageDate: "updated 17 Oct 2025",
    checked: "2026-11-08",
  },
  usaAnalytics: {
    short: "analytics.usa.gov",
    title: "analytics.usa.gov: browsers.json",
    url: "https://analytics.usa.gov/data/live/browsers.json",
    pageDate: "taken 5 Feb 2025",
    checked: "2026-11-08",
    note: "The public visiting government sites, not agency staff. It has no browser versions.",
  },
  intel: {
    short: "Intel article 000102979",
    title:
      "Intel: Simple WebGPU application Hangs with Indirect Draw Calls on UHD 700 and Iris Xe iGPUs",
    url: "http://www.intel.com/content/www/us/en/support/articles/000102979/graphics.html",
    pageDate: "last reviewed 07/02/2026, as printed",
    checked: "2026-11-08",
  },
  jpr: {
    short: "Jon Peddie Research",
    title: "Jon Peddie Research: PC GPU shipments, Q2 2026",
    url: "https://www.jonpeddie.com/news/pc-gpu-shipments-increased-10-4-q-q-up-1-1-y-y/",
    pageDate: "3 Sep 2026",
    checked: "2026-11-08",
    note: "The text gives changes in share. The shares themselves are in charts and weren't read.",
  },
  steam: {
    short: "Steam survey",
    title: "Steam Hardware & Software Survey: video cards",
    url: "https://store.steampowered.com/hwsurvey/videocard/",
    pageDate: "October 2026",
    checked: "2026-11-08",
    note: "Publishes no totals per vendor.",
  },
  arcgis: {
    short: "ArcGIS system requirements",
    title: "Esri: ArcGIS Maps SDK for JavaScript system requirements",
    url: "https://developers.arcgis.com/javascript/latest/system-requirements/",
    pageDate: "version 5.1",
    checked: "2026-11-08",
  },
  mapbox: {
    short: "Mapbox GL JS v3 guide",
    title: "Mapbox: Migrate to Mapbox GL JS v3",
    url: "https://docs.mapbox.com/mapbox-gl-js/guides/migrate-to-v3/",
    checked: "2026-11-08",
    note: "The page states no date.",
  },
  aps: {
    short: "APS Viewer v8 post",
    title: "Autodesk Platform Services: APS Viewer v8 preview is here!",
    url: "https://aps.autodesk.com/node/4105",
    pageDate: "30 Oct 2026",
    checked: "2026-11-08",
  },
  figma: {
    short: "Figma's WebGPU post",
    title: "Figma: Figma rendering, powered by WebGPU",
    url: "https://www.figma.com/blog/figma-rendering-powered-by-webgpu/",
    pageDate: "18 Sep 2025",
    checked: "2026-11-08",
  },
  unity: {
    short: "Unity 6.2 manual",
    title: "Unity Manual: WebGPU (Experimental)",
    url: "https://docs.unity3d.com/6000.2/Documentation/Manual/WebGPU.html",
    pageDate: "built 5 Feb 2026",
    checked: "2026-11-08",
  },
  cesium1140: {
    short: "Cesium releases, April 2026",
    title: "Cesium: Cesium releases in April 2026",
    url: "https://cesium.com/blog/2026/04/01/cesium-releases-in-april-2026",
    pageDate: "1 Apr 2026",
    checked: "2026-11-08",
  },
  cloudflareCanvas: {
    short: "Cloudflare canvas remoting",
    title: "Cloudflare: Browser Isolation, Canvas Remoting",
    url: "https://developers.cloudflare.com/cloudflare-one/remote-browser-isolation/canvas-remoting/index.md",
    pageDate: "updated 17 Apr 2026",
    checked: "2026-11-08",
  },
  cloudflareLimits: {
    short: "Cloudflare known limitations",
    title: "Cloudflare: Browser Isolation, known limitations",
    url: "https://developers.cloudflare.com/cloudflare-one/remote-browser-isolation/known-limitations/",
    pageDate: "updated 12 Oct 2026",
    checked: "2026-11-08",
  },
  zscaler: {
    short: "Zscaler Turbo Mode",
    title:
      "Zscaler: Productivity and security on any device, now with Turbo Mode",
    url: "https://www.zscaler.com/blogs/product-insights/productivity-and-security-any-device-now-turbo-mode",
    pageDate: "1 Nov 2024",
    checked: "2026-11-08",
  },
  menlo: {
    short: "Menlo Security post",
    title: "Menlo Security: The mobile isolation era begins",
    url: "https://www.menlosecurity.com/blog/the-mobile-isolation-era-begins",
    pageDate: "20 Mar 2021",
    checked: "2026-11-08",
  },
  cspScript: {
    short: "MDN script-src",
    title: "MDN: Content-Security-Policy, script-src",
    url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src",
    pageDate: "modified 12 Aug 2026",
    checked: "2026-11-08",
  },
  cspWorker: {
    short: "MDN worker-src",
    title: "MDN: Content-Security-Policy, worker-src",
    url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/worker-src",
    pageDate: "modified 4 Jul 2025",
    checked: "2026-11-08",
  },
  ionSelfHosted: {
    short: "Cesium ion Self-Hosted",
    title: "Cesium: Cesium ion Self-Hosted",
    url: "https://cesium.com/platform/cesium-ion/cesium-ion-self-hosted/",
    checked: "2026-11-08",
    note: "The page states no date.",
  },
  esriDisconnected: {
    short: "ArcGIS Enterprise, disconnected",
    title:
      "Esri: Deploy ArcGIS Enterprise on Kubernetes in a disconnected environment",
    url: "https://doc.esri.com/en/arcgis-enterprise-k8s/latest/deploy/deploy-in-a-disconnected-environment.html",
    checked: "2026-11-08",
    note: "The page states no date.",
  },
  atlas: {
    short: "Mapbox Atlas",
    title: "Mapbox: Atlas overview",
    url: "https://docs.mapbox.com/atlas/overview/",
    pageDate: "version 3.0.0",
    checked: "2026-11-08",
  },
  esriAccessibility: {
    short: "ArcGIS accessibility",
    title: "Esri: ArcGIS Maps SDK for JavaScript, accessibility",
    url: "https://developers.arcgis.com/javascript/latest/accessibility/",
    pageDate: "version 5.1",
    checked: "2026-11-08",
  },
  section508: {
    short: "Section 508 standards",
    title:
      "U.S. Access Board: Information and Communication Technology standards",
    url: "https://www.access-board.gov/ict/",
    checked: "2026-11-08",
  },
  luciadGuide: {
    short: "LuciadRIA 2026.0 guide",
    title: "Hexagon: LuciadRIA 2026.0 Release Guide",
    url: "https://dev.luciad.com/portal/brochures/2026_0/ReleaseGuide_LuciadRIA_2026.0.pdf",
    pageDate: "10 Feb 2026",
    checked: "2026-11-08",
    note: "Pages 1 to 5 were read. Its release notes were not.",
  },
  luciadSetup: {
    short: "LuciadRIA WebGPU setup",
    title: "Hexagon: LuciadRIA, setting up WebGPU",
    url: "https://dev.luciad.com/portal/productDocumentation/LuciadRIA/docs/articles/tutorial/getting_started/setup_webgpu.html",
    pageDate: "version 2026.1.01",
    checked: "2026-11-08",
  },
  deckgl: {
    short: "deck.gl WebGPU guide",
    title: "deck.gl: WebGPU developer guide",
    url: "https://deck.gl/docs/developer-guide/webgpu",
    checked: "2026-11-08",
    note: "The page states no date. The layer counts here are counted from its table.",
  },
  maplibre: {
    short: "MapLibre roadmap",
    title: "MapLibre GL JS roadmap: graphics modernization",
    url: "https://maplibre.org/roadmap/maplibre-gl-js/graphics-modernization",
    checked: "2026-11-08",
    note: "The page states no date or timeframe.",
  },
  maplibrePr: {
    short: "MapLibre PR 7411",
    title: "maplibre-gl-js #7411: [PoC] WebGPU Backend",
    url: "https://github.com/maplibre/maplibre-gl-js/pull/7411",
    pageDate: "opened 5 Apr 2026, closed",
    checked: "2026-11-08",
  },
  mapboxIssue: {
    short: "mapbox-gl-js issue 9646",
    title: "mapbox-gl-js #9646: WebGPU support?",
    url: "https://github.com/mapbox/mapbox-gl-js/issues/9646",
    pageDate: "opened 30 Apr 2020, open",
    checked: "2026-11-08",
  },
  threeMigration: {
    short: "three.js migration guide",
    title: "three.js wiki: Migration Guide",
    url: "https://github.com/mrdoob/three.js/wiki/Migration-Guide",
    pageDate: "edited 6 Nov 2026",
    checked: "2026-11-08",
    note: "Whether WebGPURenderer falls back to WebGL 2 wasn't confirmed: the manual's page answered 404.",
  },
  babylon: {
    short: "Babylon.js WebGPU docs",
    title: "Babylon.js documentation: WebGPU support",
    url: "https://doc.babylonjs.com/setup/support/webGPU",
    checked: "2026-11-08",
    note: "The page states no date.",
  },
  appleShare: {
    short: "Apple's App Store figures",
    title: "Apple Developer: App Store, operating system usage",
    url: "https://developer.apple.com/support/app-store/",
    pageDate: "measured 7 Jun 2026",
    checked: "2026-11-08",
  },
  trimble: {
    short: "Trimble Connect requirements",
    title: "Trimble Connect: system requirements",
    url: "https://help.trimble.com/en/trimble-connect/trimble-connect/welcome-to-trimble-connect/system-requirements",
    pageDate: "modified 4 Nov 2026",
    checked: "2026-11-08",
  },
  webkit262: {
    short: "WebKit, Safari 26.2",
    title: "WebKit: WebKit Features for Safari 26.2",
    url: "https://webkit.org/?p=17640",
    pageDate: "12 Dec 2025",
    checked: "2026-11-08",
  },
  chromeXr: {
    short: "Chrome Platform Status",
    title: "Chrome Platform Status: WebXR/WebGPU integration",
    url: "https://chromestatus.com/api/v0/features?q=webxr+webgpu",
    pageDate: "updated 26 Oct 2026",
    checked: "2026-11-08",
  },
  slangKhronos: {
    short: "Khronos on Slang",
    title: "Khronos: Khronos Group launches Slang initiative",
    url: "https://www.khronos.org/news/permalink/khronos-group-launches-slang-initiative-hosting-open-source-compiler-contributed-by-nvidia",
    pageDate: "21 Nov 2024",
    checked: "2026-11-08",
  },
  slangReleases: {
    short: "Slang releases",
    title: "shader-slang/slang: releases",
    url: "https://github.com/shader-slang/slang/releases",
    pageDate: "newest v2026.22, 10 Nov 2026",
    checked: "2026-11-13",
  },
  khrInteractivity: {
    short: "KHR_interactivity",
    title: "glTF: KHR_interactivity specification",
    url: "https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_interactivity/Specification.adoc",
    pageDate: "status Complete, Ratified by the Khronos Group",
    checked: "2026-12-05",
    note: "The status line was read on the raw spec. The extension last changed on 19 Oct 2026 (a7963af6dc), read in the repository's history, not on the page. glTF PR 2637 (Update extensions registry, merged 30 Aug 2026) moved it to the ratified list; its merge date was re-read on 5 Dec 2026.",
  },
  onnxReleases: {
    short: "ONNX releases",
    title: "onnx/onnx: releases",
    url: "https://github.com/onnx/onnx/releases",
    pageDate:
      "v1.23.2, 6 Oct (year not shown); v1.23.0 notes: IR version 13 to 14",
    checked: "2026-11-13",
    note: "Opset 28 is from the overall plan; the page names only a fix for it.",
  },
  naga: {
    short: "naga",
    title: "gfx-rs/wgpu: naga, the shader translation crate",
    url: "https://github.com/gfx-rs/wgpu/tree/trunk/naga",
    pageDate: "wgpu trunk workspace version 30.0.0",
    checked: "2026-11-13",
    note: "The crates.io page showed no version. The plan's 30.0.2 was not confirmed.",
  },
  npm: {
    short: "npm download counts",
    title: "npm: download counts API",
    url: "https://api.npmjs.org/downloads/point/last-week/three",
    pageDate: "weeks of 1 to 7 Nov, 2025 and 2026",
    checked: "2026-11-08",
    note: "The API gives no cause for a change between weeks.",
  },
  gltf21: {
    short: "glTF 2.1 tracking issue",
    title: "KhronosGroup/glTF #2585: glTF 2.1",
    url: "https://github.com/KhronosGroup/glTF/issues/2585",
    pageDate: "opened 27 May 2026, open",
    checked: "2026-11-08",
  },
  usdGlossary: {
    short: "OpenUSD glossary",
    title: "OpenUSD: USD Terms and Concepts",
    url: "https://openusd.org/release/glossary.html",
    pageDate: "version 26.11",
    checked: "2026-11-25",
  },
  aousd: {
    short: "Alliance for OpenUSD",
    title: "Alliance for OpenUSD",
    url: "https://aousd.org/",
    pageDate: "updated 15 Jul 2026",
    checked: "2026-11-08",
  },
  smallerThanPixels: {
    short: "Smaller than Pixels",
    title:
      "Schneegans, Kreskowski and Gerndt: Smaller than Pixels: Rendering Millions of Stars in Real-Time",
    url: "https://www.uni-weimar.de/de/medien/professuren/medieninformatik/vr/research/real-time-rendering/smaller-than-pixels-rendering-millions-of-stars-in-real-tim/",
    pageDate: "Eurographics 2025, short papers; the page gives no day",
    checked: "2026-11-09",
    note: "Its abstract was read, on this page and in a search result. The paper's body wasn't: its PDF came back as unreadable data, and its publisher's page refused the connection. So what it says of glare's pyramid and level weights isn't confirmed here.",
  },
  gutheTrimming: {
    short: "Guthe and others, 2005",
    title:
      "Guthe, Balázs and Klein: GPU-based trimming and tessellation of NURBS and T-Spline surfaces",
    url: "https://doi.org/10.1145/1073204.1073305",
    pageDate: "ACM Transactions on Graphics 24(3), July 2005 (SIGGRAPH 2005)",
    checked: "2026-11-11",
    note: "The venue, year and abstract were confirmed from a search summary and the University of Bayreuth's repository entry. The paper itself wasn't read.",
  },
  schollmeyerDirect: {
    short: "Schollmeyer and Fröhlich, 2009",
    title:
      "Schollmeyer and Fröhlich: Direct Trimming of NURBS Surfaces on the GPU",
    url: "https://doi.org/10.1145/1531326.1531353",
    pageDate:
      "ACM Transactions on Graphics 28(3), article 47, August 2009 (SIGGRAPH 2009)",
    checked: "2026-11-11",
    note: "The venue, year and abstract were confirmed from a search summary. The paper itself wasn't read.",
  },
  schollmeyerAntiAliased: {
    short: "Schollmeyer and Fröhlich, 2019",
    title:
      "Schollmeyer and Fröhlich: Efficient and Anti-Aliased Trimming for Rendering Large NURBS Models",
    url: "https://doi.org/10.1109/TVCG.2018.2814987",
    pageDate: "IEEE TVCG 25(3), March 2019",
    checked: "2026-11-11",
    note: "The venue, year and abstract were confirmed from a search summary. The paper itself wasn't read.",
  },
  lengyelSlug: {
    short: "Lengyel, 2017",
    title: "Lengyel: GPU-Centered Font Rendering Directly from Glyph Outlines",
    url: "https://jcgt.org/published/0006/02/02/",
    pageDate: "Journal of Computer Graphics Techniques 6(2), 2017",
    checked: "2026-11-11",
    note: "The venue, year and abstract were confirmed from a search summary. The paper itself wasn't read.",
  },
  usdBrep: {
    short: "usd-brep",
    title:
      "NVIDIA-Omniverse/usd-brep: solid modeling for OpenUSD, with the SMLib kernel",
    url: "https://github.com/NVIDIA-Omniverse/usd-brep",
    checked: "2026-11-11",
    note: "The README's first part (its description of the kernel and the USD tools) and its LICENSE file, Apache 2.0, were read. The page states no date.",
  },
  replicadOcct: {
    short: "replicad-opencascadejs",
    title: "npm: replicad-opencascadejs, an OpenCascade.js custom build",
    url: "https://registry.npmjs.org/replicad-opencascadejs",
    pageDate: "version 1.2.1, published 6 Nov 2026",
    checked: "2026-11-11",
    note: "Read from the registry's metadata: the version, its date, its license field (LGPL-2.1-only) and its integrity hash. The package's own page wasn't read.",
  },
  occtLicense: {
    short: "Open CASCADE Technology",
    title: "Open CASCADE Technology: open-source C++ platform",
    url: "https://occt3d.com/open-cascade-technology/index.html",
    checked: "2026-11-11",
    note: "Reached from the old licensing page's redirect. It says OCCT is LGPL 2.1 with an additional exception. The license and the exception's own texts weren't read.",
  },
  occtIssue1652: {
    short: "OCCT issue 1652",
    title:
      "Open-Cascade-SAS/OCCT #1652: spherical or toroidal CURVE_BOUNDED_SURFACE with a clockwise OUTER_BOUNDARY_CURVE is read as the complement of the patch",
    url: "https://github.com/Open-Cascade-SAS/OCCT/issues/1652",
    pageDate: "opened 20 Oct 2026, open, no comments",
    checked: "2026-11-11",
    note: "The issue describes a STEP file of CURVE_BOUNDED_SURFACEs. That our sphere face is the same case is likely, and not confirmed.",
  },
  nistPmi: {
    short: "NIST MBE PMI validation",
    title: "NIST: MBE PMI Validation and Conformance Testing",
    url: "https://www.nist.gov/ctl/smart-connected-systems-division/smart-connected-manufacturing-systems-group/mbe-pmi-validation",
    checked: "2026-11-11",
    note: "The page describes the test cases and the CAD models and STEP files made from them. The page states no date, and its license page wasn't re-read: the terms are as scripts/stepSamples.mjs records them.",
  },
  gardner2014: {
    short: "Gardner et al. 2014",
    title:
      "Gardner, Armstrong, Calder and Beaudoin (2014), So, How Deep Is the Mariana Trench? Marine Geodesy 37(1)",
    url: "https://scholars.unh.edu/ccom/1142",
    checked: "2026-12-05",
    note: "Read the abstract on the University of New Hampshire's repository page: the deepest sounding of the 2010 EM122 survey, 10,984 ± 25 m (95%), at 11.329903° N, 142.199305° E. The abstract doesn't name the surface the depth is measured from, and the full text (Taylor & Francis) refused the fetch, so that stays unread.",
  },
  fiveDeeps: {
    short: "Stewart and Jamieson 2019",
    title:
      "Stewart and Jamieson (2019), The five deeps: the location and depth of the deepest place in each of the world's oceans, Earth-Science Reviews 197",
    url: "https://doi.org/10.1016/j.earscirev.2019.102896",
    checked: "2026-12-05",
    note: "Read the abstract through Semantic Scholar's API (the publisher's page refused the fetch): the Challenger Deep at 10,925 m, 11.332° N, 142.202° E, from public bathymetric datasets. The abstract states no uncertainty and no reference surface.",
  },
  geoidEval: {
    short: "GeographicLib GeoidEval",
    title: "GeographicLib: GeoidEval, the geoid height at a point",
    url: "https://geographiclib.sourceforge.io/cgi-bin/GeoidEval?input=11.329903+142.199305",
    pageDate: "GeographicLib 2.5.2",
    checked: "2026-12-05",
    note: "EGM2008's geoid height at Gardner et al.'s deepest sounding (11.32990° N, 142.19930° E) is +34.3627 m above WGS84's ellipsoid (EGM96's, +34.7249 m). At 11.3733° N, 142.5917° E, the point an earlier note used, it is +35.5566 m.",
  },
  jcgm100: {
    short: "JCGM 100:2008 (GUM)",
    title:
      "JCGM 100:2008, Evaluation of measurement data: Guide to the expression of uncertainty in measurement (GUM 1995 with minor corrections)",
    url: "https://www.bipm.org/documents/20126/2071204/JCGM_100_2008_E.pdf",
    pageDate: "first edition, September 2008",
    checked: "2026-12-05",
    note: "Read the PDF's text for 2.3.1 (standard uncertainty: uncertainty expressed as a standard deviation), 2.3.4 (combined), 2.3.5 and 2.3.6 (expanded uncertainty and coverage factor; a factor is typically 2 to 3), 3.1.7 (the Guide treats the measurand as a scalar; a vector measurand and covariance matrix appear only in its examples), 4.3.7 (bounds only: a uniform distribution, u² = a²/3), E.1 (a realistic rather than a safe value), G.2.2 (1.960σ for 95% of a normal distribution, Table G.1) and G.6.6 (k = 2 as an approximation of 95%). Not read: JCGM 102:2011 (Supplement 2, any number of output quantities), which is the Guide's own extension to vectors, and the 2026 amendment.",
  },
  jcgm200: {
    short: "JCGM 200:2012 (VIM)",
    title:
      "JCGM 200:2012, International vocabulary of metrology: Basic and general concepts and associated terms (VIM), 3rd edition, 2008 version with minor corrections",
    url: "https://www.bipm.org/documents/20126/2071204/JCGM_200_2012.pdf",
    pageDate: "3rd edition, 2012",
    checked: "2026-12-05",
    note: "Read the PDF's text for 2.13 (measurement accuracy: closeness of agreement between a measured quantity value and a true quantity value; note 1: not a quantity and not given a numerical value), 2.15 (precision: agreement between replicate measurements; note 4: sometimes erroneously used to mean accuracy), 2.26, 2.30, 2.35, 2.36 (note 2: a coverage interval should not be termed a confidence interval), 2.37 (coverage probability) and 2.38 (coverage factor, usually k).",
  },
  nssda: {
    short: "NSSDA (FGDC-STD-007.3-1998)",
    title:
      "Federal Geographic Data Committee, Geospatial Positioning Accuracy Standards, Part 3: National Standard for Spatial Data Accuracy (FGDC-STD-007.3-1998)",
    url: "https://www.fgdc.gov/standards/projects/accuracy/part3/chapter3",
    pageDate: "FGDC-STD-007.3-1998",
    checked: "2026-12-05",
    note: "Read chapter 3 (the PDF the URL serves): accuracy is reported at the 95% confidence level from root-mean-square error; horizontal Accuracy_r = 1.7308 × RMSE_r when RMSE_x = RMSE_y and the error is normal (the factor 2.4477 per axis), vertical Accuracy_z = 1.9600 × RMSE_z, circular error at 90% = 2.146 × RMSE_x (1.5175 × RMSE_r), vertical error at 90% = 1.6449 × RMSE_z. It does not use the names CE90 or LE90 in the text read.",
  },
  iso19157: {
    short: "ISO 19157",
    title:
      "ISO 19157-1:2023 and ISO 19157:2013, Geographic information: Data quality",
    url: "https://www.iso.org/standard/78900.html",
    checked: "2026-12-05",
    note: "Not read. The standard is sold, and ISO's catalogue pages for the 2013 and 2023 editions refused an automated fetch (HTTP 403). The ISO/TC 211 pages that could be read give only the title and edition of Part 1 and list no measures. Anything this repository says about which measure names ISO 19157 gives positional accuracy is therefore unconfirmed until someone reads the standard or its measures register.",
  },
} as const satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;
