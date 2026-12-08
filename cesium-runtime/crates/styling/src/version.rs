//! A layout's version: `major.minor`, under CS-1779's rule. A minor version
//! only adds (a field at the end of a record, a new orientation mode, a new
//! flag bit); a reader built for `major.m` reads every `major.n`. Another
//! major version is refused by name.

/// A version: `major.minor`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Version {
    pub major: u32,
    pub minor: u32,
}

impl std::fmt::Display for Version {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}", self.major, self.minor)
    }
}

/// Every layout the stage catalog defines, by its version kind's name: what
/// the C interface answers for `CR_VERSIONED_LAYOUT`.
pub const LAYOUTS: [(&str, Version); 5] = [
    (
        crate::formats::ATTRIBUTES_LAYOUT,
        crate::formats::ATTRIBUTES_VERSION,
    ),
    (
        crate::records::BILLBOARD_LAYOUT,
        crate::records::BILLBOARD_VERSION,
    ),
    (crate::records::DECAL_LAYOUT, crate::records::DECAL_VERSION),
    (crate::ramp::RAMP_LAYOUT, crate::ramp::RAMP_VERSION),
    (
        crate::terrain::TERRAIN_SAMPLE_LAYOUT,
        crate::terrain::TERRAIN_SAMPLE_VERSION,
    ),
];
