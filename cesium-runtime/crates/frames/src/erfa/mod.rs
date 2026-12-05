//! Ports of ERFA's routines (BSD-3-Clause, `./LICENSE`), each from Cesium
//! 2.0's TypeScript port of the same routine, operation for operation.
//!
//! Today only TDB − TT (`eraDtdb`). CS-1828 adds IAU 2006/2000A (the bias,
//! precession and nutation through X, Y and s, and the Earth rotation angle)
//! here, ported from `@cesium/frames`, so the reference-frame graph and the
//! time side channel share one copy.

mod dtdb;
mod dtdb_table;

pub use dtdb::tdb_minus_tt;
pub use dtdb_table::FAIRHD;
