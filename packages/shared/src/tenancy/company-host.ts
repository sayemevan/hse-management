/**
 * What stands between a company's slug and the base domain (D-85):
 * `.` → `acme.example.com`, `-` → `acme-hse.example.com` for the base domain `hse.example.com`.
 */
export const COMPANY_HOST_SEPARATORS = ['.', '-'] as const;
export type CompanyHostSeparator = (typeof COMPANY_HOST_SEPARATORS)[number];

/** The host of a company. `baseHost` may include a port. */
export function companyHost(
  slug: string,
  baseHost: string,
  separator: CompanyHostSeparator,
): string {
  return `${slug}${separator}${baseHost}`;
}
