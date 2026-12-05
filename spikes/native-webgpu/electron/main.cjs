// CS-1782: the smallest Electron host for 2.0's engine. One window, no Node
// in the page (context isolation, the sandbox), Chromium's own WebGPU. The
// driver (../electronRun.mjs) points it at a page on a dev server of its own.
//
// SPIKE_SHOW=1 shows the window (the gallery run); otherwise it stays hidden
// and keeps rendering (no background throttling), as the Lab's headless
// browser does.

"use strict";

// Electron provides this module itself; it is no dependency of the repository.
// eslint-disable-next-line n/no-missing-require -- resolved by Electron
const { app, BrowserWindow } = require("electron");

// The Lab's browser flags (bench/suite/commands/lab.mjs), so the two runs
// differ in the host only.
app.commandLine.appendSwitch("enable-unsafe-webgpu");
app.commandLine.appendSwitch("enable-webgpu-developer-features");
app.commandLine.appendSwitch("force_high_performance_gpu");
app.commandLine.appendSwitch("js-flags", "--expose-gc");

app.whenReady().then(() => {
  const show = process.env.SPIKE_SHOW === "1";
  const window = new BrowserWindow({
    width: 1280,
    height: 900,
    show,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  // A blank page until the driver navigates it.
  window.loadURL("about:blank");
});

// Why a page or the GPU process went away, on stderr for the driver's log.
app.on("render-process-gone", (...args) => {
  const details = args[2];
  console.error(`render-process-gone ${JSON.stringify(details)}`);
});
app.on("child-process-gone", (...args) => {
  const details = args[1];
  console.error(`child-process-gone ${JSON.stringify(details)}`);
});

app.on("window-all-closed", () => app.quit());
