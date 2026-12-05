// CS-1643: cesium-runtime's style tree, read back on a GPU. Each case is a
// tree over a feature table with its CPU answers (the column evaluator, in
// binary64) and the WGSL writer's kernel, all written by the runtime's own
// test into cesium-runtime/crates/style-tree/readback/cases.json. This page
// runs each WGSL kernel on WebGPU (a compute pass) and compares every answer
// with the CPU's within the case's tolerance: |gpu - cpu| <= abs + rel |cpu|.
// The style tree writes no GLSL: CesiumJS 1.x takes styling results as data
// (CS-1778's answer, which covers 1.x too: the owner, 2026-12-05). Bools,
// ints, string ids and presence lanes compare exactly. A CPU answer the fixture
// writes as null (NaN, infinite, past float32's range, or a missing value's
// lanes) isn't compared. The GPU is free (CS-1414): float32, never bit for bit.
//
// One command runs it: `npx @cesium/dyno lab runtimeTree --port <n>`. Dyno's
// Lab lists it too (lab/pages.ts, "runtime-tree").
//
// Test support: it reads the runtime's fixture, never the runtime's sources,
// and nothing under packages/ imports it.
import casesUrl from "../cesium-runtime/crates/style-tree/readback/cases.json?url";
import type { Harness } from "../lab/harness.ts";

interface Output {
  name: string;
  lanes: number;
  kind: "float" | "bool" | "int";
  missing: boolean;
}

interface Case {
  name: string;
  note: string;
  rows: number;
  tolerance: { abs: number; rel: number };
  stride: number;
  outputs: Output[];
  uniforms: number[];
  expected: (number | null)[][];
  wgsl: {
    code: string;
    entry: string;
    uniformBinding: number | null;
    outBinding: number;
    tables: {
      binding: number;
      name: string;
      kind: "f32" | "i32" | "u32";
      data: number[];
    }[];
  };
}

export interface RuntimeTreeRow {
  name: string;
  backend: "webgpu";
  rows: number;
  compared: number;
  skipped: number;
  tolerance: { abs: number; rel: number };
  maxAbs: number;
  /** Largest error as a fraction of what the tolerance allows (pass when <= 1). */
  worstRatio: number;
  worst: {
    row: number;
    output: string;
    lane: number;
    gpu: number;
    cpu: number;
  } | null;
  compileMessages: string[];
  pass: boolean;
}

function newRow(c: Case, backend: RuntimeTreeRow["backend"]): RuntimeTreeRow {
  return {
    name: c.name,
    backend,
    rows: c.rows,
    compared: 0,
    skipped: 0,
    tolerance: c.tolerance,
    maxAbs: 0,
    worstRatio: 0,
    worst: null,
    compileMessages: [],
    pass: false,
  };
}

/** Compares the GPU's rows (`stride` floats each) with the CPU's. */
function compare(row: RuntimeTreeRow, c: Case, gpu: Float32Array): void {
  c.expected.forEach((cpuRow, i) => {
    let lane = 0;
    for (const o of c.outputs) {
      const exact = o.kind !== "float";
      for (let j = 0; j < o.lanes + (o.missing ? 1 : 0); j++, lane++) {
        const cpu = cpuRow[lane];
        if (cpu === null || cpu === undefined) {
          row.skipped++;
          continue;
        }
        const presence = j === o.lanes;
        const g = gpu[i * c.stride + lane]!;
        const err = Math.abs(g - cpu);
        const allowed =
          exact || presence
            ? 0
            : c.tolerance.abs + c.tolerance.rel * Math.abs(cpu);
        const ratio = Number.isNaN(err)
          ? Infinity
          : allowed === 0
            ? err === 0
              ? 0
              : Infinity
            : err / allowed;
        row.compared++;
        row.maxAbs = Math.max(row.maxAbs, Number.isNaN(err) ? Infinity : err);
        if (row.worst === null || ratio > row.worstRatio) {
          row.worstRatio = Math.max(row.worstRatio, ratio);
          row.worst = { row: i, output: o.name, lane: j, gpu: g, cpu };
        }
      }
    }
  });
  row.pass =
    row.compileMessages.length === 0 && row.compared > 0 && row.worstRatio <= 1;
}

/** One case's WGSL kernel on WebGPU. */
async function runWebGpu(device: GPUDevice, c: Case): Promise<RuntimeTreeRow> {
  const row = newRow(c, "webgpu");
  const module = device.createShaderModule({ code: c.wgsl.code });
  const info = await module.getCompilationInfo();
  row.compileMessages = info.messages
    .filter((m) => m.type === "error")
    .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`);
  if (row.compileMessages.length > 0) {
    return row;
  }
  const buffers: GPUBuffer[] = [];
  const upload = (data: ArrayBufferView<ArrayBuffer>, usage: number) => {
    const b = device.createBuffer({
      size: Math.max(data.byteLength, 16),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data);
    buffers.push(b);
    return b;
  };
  const entries: GPUBindGroupEntry[] = [];
  if (c.wgsl.uniformBinding !== null) {
    entries.push({
      binding: c.wgsl.uniformBinding,
      resource: {
        buffer: upload(new Float32Array(c.uniforms), GPUBufferUsage.UNIFORM),
      },
    });
  }
  for (const t of c.wgsl.tables) {
    const data =
      t.kind === "f32"
        ? new Float32Array(t.data)
        : t.kind === "i32"
          ? new Int32Array(t.data)
          : new Uint32Array(t.data);
    // Exactly the table's bytes: the kernel clamps by arrayLength.
    const b = device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(b, 0, data);
    buffers.push(b);
    entries.push({ binding: t.binding, resource: { buffer: b } });
  }
  const bytes = c.stride * c.rows * 4;
  const out = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const read = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  buffers.push(out, read);
  entries.push({ binding: c.wgsl.outBinding, resource: { buffer: out } });
  device.pushErrorScope("validation");
  const pipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module, entryPoint: c.wgsl.entry },
  });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries,
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(Math.ceil(c.rows / 64));
  pass.end();
  encoder.copyBufferToBuffer(out, 0, read, 0, bytes);
  device.queue.submit([encoder.finish()]);
  const error = await device.popErrorScope();
  if (error) {
    row.compileMessages.push(error.message);
  } else {
    await read.mapAsync(GPUMapMode.READ);
    const gpu = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    compare(row, c, gpu);
  }
  for (const b of buffers) {
    b.destroy();
  }
  return row;
}

async function runRuntimeTree(
  status: (text: string) => void = () => {},
): Promise<RuntimeTreeRow[]> {
  status("Reading the fixture…");
  const fixture = (await (await fetch(casesUrl)).json()) as { cases: Case[] };
  const out: RuntimeTreeRow[] = [];

  const adapter = await navigator.gpu?.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    throw new Error("No WebGPU adapter in this browser.");
  }
  const device = await adapter.requestDevice();
  let lost: string | undefined;
  void device.lost.then((info) => {
    lost = `${info.reason}: ${info.message}`;
  });
  status(`WebGPU: ${fixture.cases.length} cases…`);
  for (const c of fixture.cases) {
    if (lost) {
      throw new Error(`The WebGPU device was lost: ${lost}`);
    }
    out.push(await runWebGpu(device, c));
  }
  device.destroy();
  return out;
}

const fmt = (x: number): string =>
  Number.isFinite(x) ? x.toPrecision(3) : String(x);

function render(table: HTMLTableElement, rows: RuntimeTreeRow[]): void {
  table.replaceChildren();
  const head = table.createTHead().insertRow();
  for (const label of [
    "Case",
    "Compared",
    "Largest error",
    "Of the tolerance",
    "Result",
  ]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    for (const text of [
      r.name,
      `${r.compared.toLocaleString("en-US")} of ${(r.compared + r.skipped).toLocaleString("en-US")}`,
      fmt(r.maxAbs),
      fmt(r.worstRatio),
      r.pass ? "agrees" : (r.compileMessages[0] ?? "differs"),
    ]) {
      tr.insertCell().textContent = text;
    }
  }
}

export const harness: Harness = {
  mount(root) {
    const title = document.createElement("h1");
    title.textContent = "cesium-runtime's style tree, read back";
    const note = document.createElement("p");
    note.textContent =
      "Each case is a style tree over a feature table. The runtime's column evaluator answers it on the CPU in double precision; its WGSL writer's kernel runs on WebGPU, in single precision. A case agrees when every answer is within its tolerance of the CPU's (CS-1643).";
    const statusLine = document.createElement("p");
    statusLine.className = "status";
    statusLine.setAttribute("role", "status");
    const table = document.createElement("table");
    root.append(title, note, statusLine, table);
    const status = (text: string): void => {
      statusLine.textContent = text;
    };
    return {
      run: async () => {
        const rows = await runRuntimeTree(status);
        render(table, rows);
        const bad = rows.filter((r) => !r.pass).length;
        status(
          bad === 0
            ? `Done: all ${rows.length} runs agree.`
            : `Done: ${bad} of ${rows.length} runs differ.`,
        );
        return rows;
      },
    };
  },
};
