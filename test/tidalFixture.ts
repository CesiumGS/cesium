// Small stand-ins for NOAA's VDatum files, made here (CS-1745): binary GTX
// grids and the zips that hold them. Nothing here is NOAA's data.
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";

export interface FixtureGrid {
  readonly south: number;
  /** East longitude, 0 to 360. */
  readonly west: number;
  readonly dLat: number;
  readonly dLon: number;
  readonly rows: number;
  readonly cols: number;
  /** The value at a row (from the south) and column (from the west); undefined is NOAA's null. */
  readonly at: (row: number, col: number) => number | undefined;
}

/** A binary GTX file: a big-endian header, then float32 heights. */
export function gtxBytes(grid: FixtureGrid): Uint8Array {
  const bytes = new Uint8Array(40 + grid.rows * grid.cols * 4);
  const view = new DataView(bytes.buffer);
  view.setFloat64(0, grid.south);
  view.setFloat64(8, grid.west);
  view.setFloat64(16, grid.dLat);
  view.setFloat64(24, grid.dLon);
  view.setInt32(32, grid.rows);
  view.setInt32(36, grid.cols);
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      view.setFloat32(
        40 + (row * grid.cols + col) * 4,
        grid.at(row, col) ?? -88.8888,
      );
    }
  }
  return bytes;
}

/** A zip of the members, stored or deflated, with the central directory a reader needs. */
export function zipOf(
  members: ReadonlyArray<readonly [string, Uint8Array]>,
  stored = false,
): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of members) {
    const body = stored ? Buffer.from(data) : deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(stored ? 0 : 8, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    parts.push(local, nameBytes, body);
    offset += local.length + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** The surfaces a fixture region has, relative to local mean sea level, in meters. */
export interface FixtureSurfaces {
  readonly tss: (row: number, col: number) => number | undefined;
  readonly mllw: (row: number, col: number) => number | undefined;
  readonly mlw?: (row: number, col: number) => number | undefined;
  readonly mhw: (row: number, col: number) => number | undefined;
  readonly mhhw?: (row: number, col: number) => number | undefined;
}

/**
 * A region's zip as NOAA lays one out (`<name>/<name>_<surface>.gtx`, and
 * the `.met` file), with the pin setup would hold for it. `omit` leaves out
 * the members whose names end with any of its strings (`_mhw.gtx`).
 */
export function regionZip(
  name: string,
  extent: Omit<FixtureGrid, "at">,
  surfaces: FixtureSurfaces,
  mcuCm = 9,
  omit: readonly string[] = [],
): {
  zip: Buffer;
  pin: {
    name: string;
    title: string;
    mcuCm: number;
    bytes: number;
    sha256: string;
  };
} {
  const grid = (at: FixtureGrid["at"]) => gtxBytes({ ...extent, at });
  const zero = () => 0;
  const members: Array<readonly [string, Uint8Array]> = [
    [`${name}/`, new Uint8Array()],
    [
      `${name}/${name}.met`,
      new TextEncoder().encode(
        `#fixture\nminlon=${extent.west}\nmaxlon=${extent.west + (extent.cols - 1) * extent.dLon}\nminlat=${extent.south}\nmaxlat=${extent.south + (extent.rows - 1) * extent.dLat}\n`,
      ),
    ],
    [`${name}/${name}_tss.gtx`, grid(surfaces.tss)],
    [`${name}/${name}_mllw.gtx`, grid(surfaces.mllw)],
    [`${name}/${name}_mlw.gtx`, grid(surfaces.mlw ?? zero)],
    [`${name}/${name}_mhw.gtx`, grid(surfaces.mhw)],
    [`${name}/${name}_mhhw.gtx`, grid(surfaces.mhhw ?? zero)],
  ];
  const zip = zipOf(
    members.filter(([file]) => !omit.some((end) => file.endsWith(end))),
  );
  return {
    zip,
    pin: {
      name,
      title: `Fixture region ${name}`,
      mcuCm,
      bytes: zip.length,
      sha256: sha256(zip),
    },
  };
}
