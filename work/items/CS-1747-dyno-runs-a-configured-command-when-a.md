---
id: CS-1747
title: Dyno runs a configured command when a measurement ends, and configured reservation commands before and after every local measurement
kind: work
state: done
created: 2026-12-04
project: CS-389
claimed_by: orch-11-CS-1747
---

## Done when

- **Completion command.** Dyno's configuration (not its code) can name a command Dyno runs when a measurement ends, done, failed or cancelled, with the measurement's handle as an argument. It runs once, with no shell interpolation of the handle, and a failure of that command is recorded and never changes the measurement's outcome. `measure start --help` stops saying "Nothing runs when it ends". The completion record in `events.jsonl` stays.
- **Reservation commands.** Dyno's configuration can name a command to run before a local measurement starts and another after it ends, for example taking and releasing a machine-wide lock. They apply to every entry point: the command line, the web interface, and programs calling `measure start`. A before-command that fails refuses the measurement with a structured reason, and an after-command always runs, even on failure or cancel. Dyno stays the authority for reservation.
- Both are shown in `dyno capabilities --json`, without the commands' contents, and covered in `--fake` mode and by hermetic tests: a fake completion command records its handle; a failing before-command refuses with its code.
- The `dyno` skill and `bench/suite/DESIGN.md` describe them. The skill edit makes the merge the owner's.
- The owner's merge OK also covers a new place where a config file runs code: the store's `hooks.json`. It sits outside the repository, but any process running as the owner can write it.
- Config keys are data, not code: the commands are values the owner sets locally, outside the repository. Nothing that runs code is added to a checked-in config file (AGENTS.md rule 7).

## Notes

From a note by HITLd's team (2026-12-04), a proposed interface for a layer that plans work and asks Dyno for measurements through its command line. Dyno stays free of anything HITLd-specific: no imports of HITLd's code, no HITLd names in Dyno. The owner chose to file this gap. Points 3 (a completion notice without polling) and 7 (reservation hooks in configuration) of the note.

Not decided here: the farm (CS-407, CS-406); HITLd's own design.
