// The old entry point for the Lab's harnesses: it runs `dyno lab [suite ...]`
// (suite/commands/lab.mjs) and says so. Kept until the repository's docs,
// items and skills say `dyno` (CS-721).
//
//   node bench/run.mjs [suite ...]
//
// A lab run measures, so it runs inside the owner's reservation commands,
// as `dyno lab` does (withReservation, CS-1747).
import process from "node:process";
import { DynoError } from "./suite/commands/dispatch.mjs";
import { main } from "./suite/commands/lab.mjs";
import { withReservation } from "./suite/commands/measure.mjs";

const names = process.argv.slice(2);
console.error(
  `run.mjs is now \`dyno lab${names.length ? ` ${names.join(" ")}` : ""}\` (node bench/dyno.mjs lab --help)`,
);
let run;
try {
  run = await withReservation({ run: () => main(names) });
} catch (error) {
  if (!(error instanceof DynoError && error.kind === "refused")) {
    throw error;
  }
  // A failed reservation: refused, exit 4, as `dyno lab` is.
  console.error(`run.mjs: ${error.message}`);
  process.exit(4);
}
// A failing case of a gated suite (irWgsl) exits 1, as `dyno lab` does.
for (const line of run.lines ?? []) {
  console.log(line);
}
process.exitCode = run.exitCode ?? 0;
