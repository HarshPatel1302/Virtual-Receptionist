#!/usr/bin/env node
/**
 * E2E test for production Auth + Visitor APIs.
 *
 * Defaults follow the provided API reference, but can be overridden via env vars:
 * - AUTH_BASE, VISITOR_BASE
 * - USERNAME, PASSWORD
 * - IMAGE_PATH
 * - UPLOAD_COVER_URL (default https://meetservice.cubeone.in/api/v1/upload-cover)
 * - VISITOR_NAME, VISITOR_MOBILE, COMING_FROM
 * - PURPOSE_CATEGORY_ID (1=Meeting, 2=Delivery)
 */

const fs = require("node:fs");
const path = require("node:path");

function mask(value) {
  const str = String(value || "");
  if (!str) return "";
  if (str.length <= 10) return `${str.slice(0, 3)}…${str.slice(-2)}`;
  return `${str.slice(0, 6)}…${str.slice(-4)}`;
}

function formatCheckInDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function readJsonResponse(res) {
  const text = await res.text();
  try {
    return { ok: res.ok, status: res.status, json: text ? JSON.parse(text) : null, text };
  } catch {
    return { ok: res.ok, status: res.status, json: null, text };
  }
}

function loadSandeshMember() {
  const raw = fs.readFileSync(path.join(process.cwd(), "member_details.json"), "utf8");
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : parsed.member_details || [];

  const targetName = String(process.env.MEMBER_NAME || "Pradeep").trim().toLowerCase();
  const targetMobile = String(process.env.MEMBER_MOBILE || "9307764996").trim();

  const match =
    list.find((m) => String(m?.mobile_number || "").trim() === targetMobile) ||
    list.find((m) => String(m?.name || "").trim().toLowerCase() === targetName) ||
    null;

  if (!match) {
    throw new Error(
      `Member not found in member_details.json for name="${targetName}" or mobile="${targetMobile}".`
    );
  }

  return match;
}

async function main() {
  const AUTH_BASE = (process.env.AUTH_BASE || "https://societybackend.cubeone.in/api").replace(/\/+$/, "");
  const VISITOR_BASE = (process.env.VISITOR_BASE || "https://stggateapi.cubeone.in/api").replace(/\/+$/, "");
  const UPLOAD_COVER_URL = (
    process.env.UPLOAD_COVER_URL || "https://meetservice.cubeone.in/api/v1/upload-cover"
  ).replace(/\/+$/, "");

  const USERNAME = process.env.USERNAME || "";
  const PASSWORD = process.env.PASSWORD || "";

  if (!USERNAME || !PASSWORD) {
    console.error("Error: USERNAME and PASSWORD environment variables are required.");
    process.exit(1);
  }


  const COMPANY_ID = Number(process.env.COMPANY_ID || 8196);
  const COMPANY_NAME = process.env.COMPANY_NAME || "cyberone";

  const VISITOR_NAME = process.env.VISITOR_NAME || "Pradeep";
  const VISITOR_MOBILE = String(process.env.VISITOR_MOBILE || "9307764996").trim();
  const COMING_FROM = process.env.COMING_FROM || "Amazon";
  const PURPOSE_CATEGORY_ID = Number(process.env.PURPOSE_CATEGORY_ID || 1);

  const imagePath = path.resolve(
    process.env.IMAGE_PATH || path.join("public", "uploads", "visitor_1775218126990.jpg")
  );
  if (!fs.existsSync(imagePath)) {
    throw new Error(`Image not found at ${imagePath}. Set IMAGE_PATH to a valid file.`);
  }
  const header = fs.readFileSync(imagePath).subarray(0, 2);
  const isJpeg = header[0] === 0xff && header[1] === 0xd8;
  if (!isJpeg) {
    throw new Error(`IMAGE_PATH is not a valid JPEG (missing FF D8 header): ${imagePath}`);
  }

  const member = loadSandeshMember();

  const results = {
    config: {
      authBase: AUTH_BASE,
      visitorBase: VISITOR_BASE,
      username: USERNAME,
      visitor_name: VISITOR_NAME,
      visitor_mobile: VISITOR_MOBILE,
      member_name: member.name,
      member_mobile: member.mobile_number,
      member_ids: member.member_ids,
    },
    steps: {},
  };

  // STEP 1: Login
  const loginRes = await fetch(`${AUTH_BASE}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
  });
  const login = await readJsonResponse(loginRes);
  const token = login?.json?.data?.access_token || null;

  results.steps.login = {
    ok: login.ok && Boolean(token),
    status: login.status,
    token_preview: token ? mask(token) : null,
    response_keys: login.json ? Object.keys(login.json) : null,
    error: login.ok ? null : login.text?.slice(0, 300),
  };
  if (!token) {
    throw new Error(
      `Login did not return data.access_token. Status=${login.status}. Body=${(login.text || "").slice(0, 500)}`
    );
  }

  const authHeader = { Authorization: `Bearer ${token}` };

  // STEP 2: Upload visitor photo (meet-service → data.s3_link)
  const imgBuf = fs.readFileSync(imagePath);
  const form = new FormData();
  form.append("cover_image", new Blob([imgBuf], { type: "image/jpeg" }), path.basename(imagePath));

  const uploadRes = await fetch(UPLOAD_COVER_URL, {
    method: "POST",
    headers: { ...authHeader },
    body: form,
  });
  const upload = await readJsonResponse(uploadRes);
  const filePath =
    upload?.json?.data?.s3_link || upload?.json?.data?.file_path || null;

  results.steps.uploadFile = {
    ok: upload.ok && Boolean(filePath),
    status: upload.status,
    file_path_preview: filePath ? String(filePath).slice(0, 60) + (String(filePath).length > 60 ? "…" : "") : null,
    error: upload.ok ? null : upload.text?.slice(0, 300),
  };
  if (!filePath) {
    throw new Error(
      `upload-cover did not return data.s3_link. Status=${upload.status}. Body=${(upload.text || "").slice(0, 500)}`
    );
  }

  // STEP 3: Create visitor entry
  const entryRes = await fetch(`${VISITOR_BASE}/visitor/entry`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader },
    body: JSON.stringify({
      name: VISITOR_NAME,
      mobile_number: VISITOR_MOBILE,
      visitor_image: filePath,
      coming_from: COMING_FROM,
    }),
  });
  const entry = await readJsonResponse(entryRes);
  const visitorId = entry?.json?.data?.visitor_id ?? null;

  results.steps.entry = {
    ok: entry.ok && visitorId != null,
    status: entry.status,
    visitor_id: visitorId,
    already_registered: Boolean(entry?.json?.data?.already_registered),
    error: entry.ok ? null : entry.text?.slice(0, 300),
  };
  if (visitorId == null) {
    throw new Error(
      `entry did not return data.visitor_id. Status=${entry.status}. Body=${(entry.text || "").slice(0, 500)}`
    );
  }

  // STEP 4: Create visitor log
  const checkIn = formatCheckInDate(new Date());
  const logPayload = {
    visitor_id: visitorId,
    visitor_count: 1,
    visitor_check_in: checkIn,
    is_always_allowed: 0,
    company_id: COMPANY_ID,
    company_name: COMPANY_NAME,
    mobile_number: VISITOR_MOBILE,
    name: VISITOR_NAME,
    visitor_purpose_category_id: PURPOSE_CATEGORY_ID,
    visitor_coming_from: COMING_FROM,
    member_details: [
      {
        name: member.name,
        unit_id: member.unit_id,
        member_ids: member.member_ids,
        building_unit: member.building_unit,
        mobile_number: member.mobile_number,
      },
    ],
  };

  const logRes = await fetch(`${VISITOR_BASE}/visitor/log`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader },
    body: JSON.stringify(logPayload),
  });
  const log = await readJsonResponse(logRes);
  const visitorLogId = log?.json?.data?.visitor_log_id ?? null;

  results.steps.log = {
    ok: log.ok && visitorLogId != null,
    status: log.status,
    visitor_log_id: visitorLogId,
    already_logged: Boolean(log?.json?.data?.already_logged),
    in_time: log?.json?.data?.in_time ?? null,
    user_id: log?.json?.data?.user_id ?? null,
    purpose_category: log?.json?.data?.purpose_category ?? null,
    error: log.ok ? null : log.text?.slice(0, 300),
  };
  if (visitorLogId == null) {
    throw new Error(
      `log did not return data.visitor_log_id. Status=${log.status}. Body=${(log.text || "").slice(0, 500)}`
    );
  }

  // STEP 5: Send FCM notification
  const fcmPayload = {
    name: VISITOR_NAME,
    mobile: VISITOR_MOBILE,
    purpose: "1",
    in_time: checkIn,
    user_id: member.member_ids,
    member_id: member.member_ids,
    visitor_count: 1,
    company_id: COMPANY_ID,
    member_mobile_number: member.mobile_number,
    visitor_id: visitorId,
    visitor_log_id: visitorLogId,
    purpose_category: String(PURPOSE_CATEGORY_ID),
    self_check_in: "0",
  };

  const fcmRes = await fetch(`${VISITOR_BASE}/visitor/sendFcmNotification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader },
    body: JSON.stringify(fcmPayload),
  });
  const fcm = await readJsonResponse(fcmRes);

  results.steps.sendFcmNotification = {
    ok: fcm.ok && Boolean(fcm?.json?.success),
    status: fcm.status,
    message: fcm?.json?.message ?? null,
    error: fcm.ok ? null : fcm.text?.slice(0, 300),
  };

  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error("E2E test failed:", err?.message || err);
  process.exitCode = 1;
});
