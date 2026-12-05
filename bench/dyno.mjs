#!/usr/bin/env node
// dyno: one command line for Dyno's runs, the Lab, its servers, its data and
// its measurements (CS-721). `dyno --help` lists the commands; the table is
// suite/commands/table.mjs, the dispatcher suite/commands/dispatch.mjs.
//
//   node bench/dyno.mjs <command> [options]   (npm run dyno:cli -- …)
import process from "node:process";
import { cli } from "./suite/commands/table.mjs";

const code = await cli(process.argv.slice(2));
process.exitCode = code;
if (process.env.DYNO_MEASUREMENT) {
  // A measurement's command ends when its command does (CS-1757). A run
  // that failed after its servers were listening would otherwise stay up,
  // holding the benchmark run lock, with its error unread in a pipe the
  // worker reads only when the process ends. The write's callback runs once
  // what was printed is out.
  process.stdout.write("", () => process.exit(code));
}
