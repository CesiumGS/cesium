---
id: CS-1746
title: The design globe's first ion slot shows the Metrostation model through its Sandcastle share key, with its frame and placement
kind: work
state: done
created: 2026-12-04
project: CS-189
claimed_by: orch-11-CS-1746
---

## Done when

- The design globe's first ion slot (`ION_SLOTS` in `examples/design-globe/sites.ts`) loads the Metrostation model through its Sandcastle share key. The key is read from where the example's other share keys come from (Dyno's settings or `.env.local`), never committed, logged or put in a URL.
- Its engineering frame (CRS, units, site transform) and placement mode are found from the model's own metadata, and stated with their source. Where the source doesn't say, the item says "can't tell" rather than guessing.
- When the key has expired (after 2027-01-01) or is refused, the slot shows a clear message naming the reason, not a blank.
- The second slot stays empty and hidden.
- It holds to the UI bar, and is checked on the executor's own server.

## Notes

The owner answered CS-254 on 2026-12-04: "use the metrostation key for now, and we'll get a new key after that one expires".
