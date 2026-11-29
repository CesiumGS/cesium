import type { NameFragment } from "../types.ts";

export default {
  ui: {
    type: `
      ContentMix CreditSource CreditsHandle EngineInspectOptions
      EngineSnapshotOptions GlobeKind Inspectable InspectorHandle
      InspectorOptions InspectorSnapshot MemoryRow ModelLoad
      ObserverControlKind ObserverPanelHandle ObserverPanelOptions
      ObserverPanelSection OrbitContext OrbitOptions OrbitPlan PickInfo
      ProfileFeature ProfileSnapshot Recordable StagePercentiles TickEvent TilesetSource TimeControlsHandle
      TimeControlsOptions TimeMark TimeZoneChoice ViewerOptions ViewerWarning
      ZoomTarget
    `,
  },
} satisfies NameFragment;
