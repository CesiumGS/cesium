export const NOTICES: string;
export const LICENSES: string[];
export const BEGIN: string;
export const END: string;
export function blockOf(notices: string): string;
export function withBlock(license: string, notices: string): string;
