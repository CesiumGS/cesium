import { Queue, RuntimeError } from "@cesium/core";
import { DracoLoader, TaskProcessor } from "../../index.js";

describe("Scene/DracoLoader", function () {
  let savedDecoderTaskProcessor;
  let savedTaskProcessorReady;
  let savedError;
  let savedDecodeQueue;

  beforeEach(function () {
    savedDecoderTaskProcessor = DracoLoader._decoderTaskProcessor;
    savedTaskProcessorReady = DracoLoader._taskProcessorReady;
    savedError = DracoLoader._error;
    savedDecodeQueue = DracoLoader._decodeQueue;

    DracoLoader._decoderTaskProcessor = undefined;
    DracoLoader._taskProcessorReady = false;
    DracoLoader._error = undefined;
    DracoLoader._decodeQueue = new Queue();
  });

  afterEach(function () {
    DracoLoader._decoderTaskProcessor = savedDecoderTaskProcessor;
    DracoLoader._taskProcessorReady = savedTaskProcessorReady;
    DracoLoader._error = savedError;
    DracoLoader._decodeQueue = savedDecodeQueue;
  });

  function createDecodeOptions() {
    return {
      array: new Uint8Array(4),
    };
  }

  it("starts queued decodes in order as running decodes settle", async function () {
    spyOn(TaskProcessor.prototype, "initWebAssemblyModule").and.returnValue(
      Promise.resolve(true),
    );
    const error = new Error("decode failed");
    const scheduleTask = spyOn(
      TaskProcessor.prototype,
      "scheduleTask",
    ).and.returnValues(
      Promise.resolve("result0"),
      undefined, // busy: decode 1 stays queued
      Promise.reject(error),
      undefined, // busy: decode 2 stays queued
      Promise.resolve("result2"),
    );

    const options0 = createDecodeOptions();
    const options1 = createDecodeOptions();
    const parameters2 = {
      buffer: new Uint8Array(4),
    };

    const promise0 = DracoLoader.decodeBufferView(options0);
    const promise1 = DracoLoader.decodeBufferView(options1);
    const promise2 = DracoLoader.decodePointCloud(parameters2);

    await expectAsync(promise0).toBeResolvedTo("result0");
    await expectAsync(promise1).toBeRejectedWith(error);
    await expectAsync(promise2).toBeResolvedTo("result2");
    expect(scheduleTask).toHaveBeenCalledWith(options0, [
      options0.array.buffer,
    ]);
    expect(scheduleTask).toHaveBeenCalledWith(parameters2, [
      parameters2.buffer.buffer,
    ]);
  });

  it("drops queued decodes that are cancelled before they start", async function () {
    spyOn(TaskProcessor.prototype, "initWebAssemblyModule").and.returnValue(
      Promise.resolve(true),
    );
    spyOn(TaskProcessor.prototype, "scheduleTask").and.returnValues(
      Promise.resolve("result0"),
      undefined, // busy: decode 2 stays queued
      Promise.resolve("result2"),
    );

    const promise0 = DracoLoader.decodeBufferView(createDecodeOptions());
    const promise1 = DracoLoader.decodeBufferView(
      createDecodeOptions(),
      () => true,
    );
    const promise2 = DracoLoader.decodeBufferView(createDecodeOptions());

    await expectAsync(promise0).toBeResolvedTo("result0");
    await expectAsync(promise1).toBeRejectedWithError(
      RuntimeError,
      "Draco decode was cancelled.",
    );
    await expectAsync(promise2).toBeResolvedTo("result2");
  });

  it("waits for the decoder to initialize", async function () {
    spyOn(TaskProcessor.prototype, "initWebAssemblyModule").and.returnValue(
      Promise.resolve(true),
    );
    const scheduleTask = spyOn(
      TaskProcessor.prototype,
      "scheduleTask",
    ).and.returnValue(Promise.resolve("result"));

    const options = createDecodeOptions();
    const promise = DracoLoader.decodeBufferView(options);
    expect(scheduleTask).not.toHaveBeenCalled();

    await expectAsync(promise).toBeResolvedTo("result");
    expect(scheduleTask).toHaveBeenCalledWith(options, [options.array.buffer]);
  });

  it("rejects decodes when the decoder fails to initialize", async function () {
    spyOn(TaskProcessor.prototype, "initWebAssemblyModule").and.returnValue(
      Promise.resolve(false),
    );
    const scheduleTask = spyOn(TaskProcessor.prototype, "scheduleTask");

    const queuedPromise = DracoLoader.decodeBufferView(createDecodeOptions());

    await expectAsync(queuedPromise).toBeRejectedWithError(
      RuntimeError,
      "Draco decoder could not be initialized.",
    );

    await expectAsync(
      DracoLoader.decodeBufferView(createDecodeOptions()),
    ).toBeRejectedWithError(
      RuntimeError,
      "Draco decoder could not be initialized.",
    );
    expect(scheduleTask).not.toHaveBeenCalled();
  });
});
