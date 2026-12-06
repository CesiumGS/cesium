---
id: CS-1786
title: cesium-runtime serves hosts outside the browser, and what it shares is set
kind: milestone
state: planned
created: 2026-12-04
project: CS-1648
outcome: Native hosts call cesium-runtime through a versioned C interface, 2.0's engine is shown on a native WebGPU, and what else the runtime shares across viewers is decided.
done_when:
  - "c1: cesium-runtime has a C interface over its job types and payloads, with a cbindgen header checked in CI and separate, versioned payloads (CS-1779), and a C program links it on macOS and Windows."
  - "c2: A spike shows what of 2.0's engine runs on a native WebGPU (Deno on wgpu, Node on Dawn), with the Lab's parity against the browser, and its options come back to the owner."
  - "c3: A design says what else cesium-runtime shares across viewers, math first, and the owner has answered its decisions."
  - "c4: cesium-runtime holds the reference-frame graph for every viewer, through WebAssembly and C, with ephemerides in a separate optional data package (CS-1925 B), and @cesium/frames is a thin layer over it (CS-1924 A)."
constraints: [CS-1781 c1, CS-1782 c2, CS-1783 c3, CS-1815 c1, CS-1821 c3, CS-1822 c3, CS-1823 c3, CS-1824 c3, CS-1825 c3, CS-1826 c3, CS-1827 c3, CS-1828 c3, CS-1848 c1, CS-1863 c3, CS-1875 c2, CS-1876 c2, CS-1877 c2, CS-1880 c3, CS-1924 c3, CS-1925 c3, CS-1926 c3, CS-1927 c4, CS-1928 c4, CS-1929 c4, CS-1930 c4, CS-1931 c4, CS-1935 c3, CS-1940 c4, CS-1941 c3, CS-1955 c4, CS-1956 c4, CS-1932 c4, CS-1973 c4, CS-1974 c4, CS-1975 c4]
check: "study the three reports: the C test program's run on both systems, the native WebGPU spike's parity runs, and the sharing design's answered decisions"
---

## Done when

Shaped on 2026-12-05 from its three items.

## Notes

Filed on 2026-12-05 for CS-1457's follow-ups that belong to 2.0 and cesium-runtime. Asked whether to commit the three into alpha.1, the owner said "yes". Native's and the plugins' changes are a parallel project (CS-1778).

The owner, 2026-12-05, placed CS-1880's graph build items in alpha.1: "All four in alpha.1 (Recommended)" (CS-1928 to CS-1931, with CS-1927), as clause c4.
