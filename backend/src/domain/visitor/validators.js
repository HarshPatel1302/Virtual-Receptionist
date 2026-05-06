/**
 * Visitor input validators.
 * Pure functions — no I/O, no framework deps.
 */

function isValidMobileNumber(value) {
  const numStr = String(value ?? "").trim();
  const isValidMobile = /^[6-9]\d{9}$/.test(numStr);
  const isDummy = /^(.)\1{9}$/.test(numStr) || numStr === "1234567890";
  return isValidMobile && !isDummy;
}

function pickMobileNumber(payload) {
  if (!payload || typeof payload !== "object") return "";
  return String(
    payload.mobile_number ??
    payload.mobile ??
    payload.mobileNumber ??
    payload.phone ??
    payload.phone_number ??
    ""
  ).trim();
}

module.exports = { isValidMobileNumber, pickMobileNumber };
