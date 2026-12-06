export const TIDAL_ORIGIN: string;
export const TIDAL_PAGE: string;
export const TIDAL_TERMS: string;
export const TIDAL_UNCERTAINTY_PAGE: string;
export interface TidalRegion {
  name: string;
  title: string;
  mcuCm: number;
  bytes: number;
  sha256: string;
  note?: string;
}
export const TIDAL_REGIONS: readonly TidalRegion[];
