// The old entry point for the benchmark suite: it runs `dyno suite <command>`
// (commands/suite.mjs) and says so. Kept until the repository's docs, items
// and skills say `dyno` (CS-721).
//
//   node bench/suite/cli.mjs <command> [options]
//
// The commands that measure run inside the owner's reservation commands,
// as `dyno suite <command>` does (withReservation, CS-1747).
import process from "node:process";
import {
  MEASURING_SUITE_COMMANDS,
  withReservation,
} from "./commands/measure.mjs";
import { main } from "./commands/suite.mjs";

const argv = process.argv.slice(2);
console.error(
  `cli.mjs is now \`dyno suite ${argv[0] ?? "list"}\` (node bench/dyno.mjs suite --help)`,
);
try {
  const suite = () => main(argv, { as: ["node", "bench/suite/cli.mjs"] });
  const result = MEASURING_SUITE_COMMANDS.has(argv[0])
    ? await withReservation({ run: suite })
    : await suite();
  process.exitCode = result.exitCode ?? 0;
} catch (error) {
  // As before: one plain line for a refused or malformed command, exit 1.
  console.error(`cli.mjs: ${error.message}`);
  process.exitCode = 1;
}
