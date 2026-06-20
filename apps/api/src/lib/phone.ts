/**
 * Mask middle digits in E.164 phone numbers for safe logging.
 * Example: +911234567890 → +911******90
 */
export function maskPhoneE164(phone: string): string {
  if (!phone || phone.length <= 6) return '***';
  const start = phone.slice(0, 4);
  const end = phone.slice(-2);
  return `${start}******${end}`;
}
