/**
 * The administrator's account is named by its email in the ADMIN_EMAIL environment variable
 * (several may be listed with commas). Without it nobody is the administrator.
 */
export function isAdminEmail(email: string): boolean {
  const list = (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim().toLowerCase());
  return email !== "" && list.includes(email.toLowerCase());
}
