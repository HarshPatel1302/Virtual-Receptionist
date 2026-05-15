import {
  getVisitorCoverUploadUrl,
  COMPANY_NAME,
  getStoredAuthToken,
  getAuthHeaders,
  getVisitorBaseUrl,
  getCompanyId,
  resolveUrl,
  readJsonResponse,
  getErrorMessage,
  cleanMobile,
  formatCheckInDate,
} from "./client";

/**
 * Upload the captured visitor image.
 */
export const uploadVisitorImage = async (blob) => {
  const mime =
    blob.type && blob.type !== "application/octet-stream" ? blob.type : "image/jpeg";
  const ext =
    mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const file =
    blob instanceof File && blob.name
      ? blob
      : new File([blob], `visitor-cover.${ext}`, { type: mime, lastModified: Date.now() });

  const fd = new FormData();
  fd.append("cover_image", file);

  try {
    const token = getStoredAuthToken();
    const r = await fetch(getVisitorCoverUploadUrl(), {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Accept: "application/json",
      },
      body: fd,
    });

    const { data: d, unauthorized } = await readJsonResponse(r);
    if (unauthorized) {
      throw new Error("Session expired. Please log in again.");
    }
    const uploadOk =
      r.ok &&
      (d?.success === true ||
        d?.status === "success" ||
        Number(d?.status) === 200 ||
        d?.data?.s3_link ||
        d?.data?.file_path ||
        d?.s3_link ||
        d?.file_path);
    if (uploadOk) {
      // Visitor entry expects the public image URL from meet-service (S3).
      return (
        d?.data?.s3_link ||
        d?.data?.file_path ||
        d?.s3_link ||
        d?.file_path ||
        ""
      ).trim();
    }

    if (d?.message && (d.message.includes("existence") || d.message.includes("signature"))) {
      console.warn("UPLOAD SERVICE ERROR:", d.message);
      return "412/fallback_visitor.jpg";
    }

    throw new Error(getErrorMessage(d, "Upload failed"));
  } catch (err) {
    if (String(err?.message || "").includes("Session expired")) {
      throw err;
    }
    console.error("Upload process failed:", err);
    return "412/fallback_visitor.jpg";
  }
};

export const createVisitorEntry = async (s) => {
  const mobile = cleanMobile(s.visitor_mobile);
  const visitorImage = String(s.file_path || s.visitor_image || "").trim();
  if (!visitorImage) {
    throw new Error("Visitor image upload failed. Please try again.");
  }

  const form = new FormData();
  form.append("name", String(s.visitor_name || "").trim());
  form.append("mobile_number", mobile);
  form.append("visitor_image", visitorImage);
  form.append("coming_from", s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest"));

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/entry"), {
    method: "POST",
    headers: { ...getAuthHeaders() },
    body: form,
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok) throw new Error(getErrorMessage(d, "Visitor entry failed"));
  return d.data?.visitor_id ?? d.visitor_id ?? d.data?.id;
};

export const addVisitorLog = async (s) => {
  const checkIn = formatCheckInDate(new Date());
  const purposeCategoryId = s.purpose === "Delivery" ? 2 : 1;
  const mobile = cleanMobile(s.visitor_mobile);

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/log"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      visitor_id: s.visitor_id,
      visitor_count: 1,
      visitor_check_in: checkIn,
      is_always_allowed: 0,
      company_id: getCompanyId(),
      company_name: COMPANY_NAME,
      mobile_number: mobile,
      name: s.visitor_name,
      visitor_purpose_category_id: purposeCategoryId,
      visitor_coming_from: s.coming_from || (s.purpose === "Delivery" ? "Delivery" : "Guest"),
      member_details: s.member_details,
    }),
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok || !d?.success) throw new Error(getErrorMessage(d, "Log failed"));

  const visitor_log_id = d?.data?.visitor_log_id ?? d?.visitor_log_id ?? d?.data?.id;
  const in_time = d?.data?.in_time ?? d?.data?.visitor_check_in ?? d?.in_time ?? checkIn;
  const user_id = d?.data?.user_id ?? d?.user_id ?? s.member_details?.[0]?.member_ids;

  return {
    visitor_log_id,
    in_time,
    user_id,
    purpose_category: d?.data?.purpose_category ?? d?.purpose_category ?? purposeCategoryId,
  };
};

export const sendFcmNotification = async (s) => {
  const m = s.member_details?.[0] || {};
  const memberMobile = cleanMobile(m.mobile_number || m.member_mobile_number || "");
  const visitorMobile = cleanMobile(s.visitor_mobile);
  const purposeCategory = s.purpose_category ?? (s.purpose === "Delivery" ? 2 : 1);
  const inTime = s.visitor_check_in || formatCheckInDate(new Date());

  const userId = s.user_id || m.member_id || m.member_ids || "";
  const memberId = m.member_id || m.member_ids || userId || "";

  const r = await fetch(resolveUrl(getVisitorBaseUrl(), "/visitor/sendFcmNotification"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      name: s.visitor_name,
      mobile: visitorMobile,
      purpose: "1",
      in_time: inTime,
      user_id: userId,
      member_id: memberId,
      visitor_count: 1,
      company_id: getCompanyId(),
      member_mobile_number: memberMobile,
      visitor_id: s.visitor_id,
      visitor_log_id: s.visitor_log_id,
      purpose_category: String(purposeCategory),
      self_check_in: "0",
    }),
  });

  const { data: d, unauthorized } = await readJsonResponse(r);
  if (unauthorized) throw new Error("Session expired. Please log in again.");
  if (!r.ok) throw new Error(getErrorMessage(d, "FCM Notification failed"));
  return d;
};
