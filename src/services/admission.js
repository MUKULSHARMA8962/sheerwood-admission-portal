const APPLICATION_ID_KEY = "sheerwood-new-admission-id";
const DOCUMENTS_KEY = "sheerwood-new-admission-documents";
const APPLICATION_DATA_KEY = "sheerwood-admission-data";
const REFERRAL_ATTRIBUTION_KEY = "sheerwood-admission-referral";
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

let admissionStorageScope = "anonymous";
// Form pages save automatically and also save when a parent continues,
// uploads a file, or submits. Keep those writes in order so a slow automatic
// save cannot race the explicit action that follows it.
let draftSaveQueue = Promise.resolve();

function scopedStorageKey(baseKey) {
  return `${baseKey}:${admissionStorageScope}`;
}

export function captureReferralAttribution(search = window.location.search) {
  const parameters = new URLSearchParams(search);
  const existing = getReferralAttribution();
  const requestedSource = parameters.get("source")?.trim().toLowerCase();
  const source = requestedSource || existing.lead_source || "direct";
  if (!requestedSource && existing.lead_source) return existing;

  const referral = {
    lead_source: source,
    campaign_id: parameters.get("campaign_id")?.trim() || (source === "direct" ? "ORGANIC" : ""),
    referral_code: parameters.get("referral_code")?.trim().toUpperCase() || parameters.get("token")?.trim().toUpperCase() || "",
    first_visit: existing?.first_visit || new Date().toISOString(),
  };
  localStorage.setItem(REFERRAL_ATTRIBUTION_KEY, JSON.stringify(referral));
  return referral;
}

export function getReferralAttribution() {
  try {
    const value = JSON.parse(localStorage.getItem(REFERRAL_ATTRIBUTION_KEY) || "null");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function setAdmissionStorageOwner(identifier) {
  const normalizedIdentifier = String(identifier || "").trim().toLowerCase();
  admissionStorageScope = normalizedIdentifier ? encodeURIComponent(normalizedIdentifier) : "anonymous";
}

const admissionDocumentLabels = {
  "report-card": "Report Card",
  "aadhaar-card": "Aadhaar Card",
  "birth-certificate": "Birth Certificate",
  passport: "Passport",
  "national-id-card": "National ID Card",
  "student-photo": "Student Photograph",
  "father-photo": "Father's Photograph",
  "mother-photo": "Mother's Photograph",
};

export const REQUIRED_ADMISSION_DOCUMENT_IDS = [
  "report-card",
  "aadhaar-card",
  "birth-certificate",
];

const documentStatusLabels = {
  uploaded: "Uploaded",
  under_verification: "Under Verification",
  verified: "Verified",
  reupload_required: "Re-upload required",
  rejected: "Rejected",
};

const applicationStatusLabels = {
  draft: "Draft — not submitted",
  new_application: "Application started",
  submitted: "Pending",
  pending: "Pending",
  document_verification: "Under Verification",
  pending_approval: "Documents Verified",
  uploaded: "Documents uploaded",
  under_verification: "Under Verification",
  documents_verified: "Documents Verified",
  needs_information: "Information required",
  approved: "Admission approved",
  rejected: "Admission not approved",
};

function readableStatus(value) {
  return String(value || "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function getAdmissionDocumentLabel(documentKey) {
  return admissionDocumentLabels[documentKey] || readableStatus(documentKey);
}

export function getDocumentStatusLabel(status) {
  return documentStatusLabels[status === "submitted" ? "uploaded" : status === "approved" ? "verified" : status] || readableStatus(status) || "Not Uploaded";
}

export function getApplicationStatusLabel(status) {
  return applicationStatusLabels[status] || readableStatus(status) || "Application not started";
}

export function getNewAdmissionId() {
  const existingId = localStorage.getItem(scopedStorageKey(APPLICATION_ID_KEY));
  if (existingId) return existingId;

  const applicationId = `SHW-ADM-2027-${Math.floor(100000 + Math.random() * 900000)}`;
  localStorage.setItem(scopedStorageKey(APPLICATION_ID_KEY), applicationId);
  return applicationId;
}

// Reading an application must never create one.  A new number is assigned only
// when a parent starts saving an admission draft.
export function getStoredAdmissionId() {
  return String(localStorage.getItem(scopedStorageKey(APPLICATION_ID_KEY)) || "").trim();
}

export function setNewAdmissionId(applicationNumber) {
  const normalizedApplicationNumber = String(applicationNumber || "").trim();
  if (!normalizedApplicationNumber) return "";
  localStorage.setItem(scopedStorageKey(APPLICATION_ID_KEY), normalizedApplicationNumber);
  return normalizedApplicationNumber;
}

export function startNewAdmission() {
  localStorage.removeItem(scopedStorageKey(APPLICATION_ID_KEY));
  localStorage.removeItem(scopedStorageKey(DOCUMENTS_KEY));
  sessionStorage.removeItem(scopedStorageKey(APPLICATION_DATA_KEY));
  sessionStorage.removeItem("sheerwood-applying-class");
  return getNewAdmissionId();
}

export function selectAdmission(status) {
  setNewAdmissionId(status.application.application_number);
  syncAdmissionDataFromDatabase(status.application.form_data || {});
  syncAdmissionDocumentsFromDatabase(status.documents || []);
  sessionStorage.removeItem("sheerwood-applying-class");
}

const defaultDocuments = [
  { id: "report-card", name: "Report Card", status: "Not Uploaded", file: "" },
  { id: "aadhaar-card", name: "Aadhaar Card", status: "Not Uploaded", file: "" },
  { id: "birth-certificate", name: "Birth Certificate", status: "Not Uploaded", file: "" },
];

const admissionDocumentIds = new Set(defaultDocuments.map((document) => document.id));

export function getAdmissionDocuments() {
  const documentsKey = scopedStorageKey(DOCUMENTS_KEY);
  const savedDocuments = localStorage.getItem(documentsKey);
  if (savedDocuments) {
    const documents = JSON.parse(savedDocuments).filter((document) => admissionDocumentIds.has(document.id)).map((document) => {
      if (document.status === "Submitted") return { ...document, status: document.file ? "Uploaded" : "Not Uploaded" };
      if (document.status === "Approved") return { ...document, status: document.file ? "Verified" : "Not Uploaded" };
      return { ...document, file: document.file || "" };
    });
    localStorage.setItem(documentsKey, JSON.stringify(documents));
    return documents;
  }
  localStorage.setItem(documentsKey, JSON.stringify(defaultDocuments));
  return defaultDocuments;
}

export function updateAdmissionDocument(documentId, status, reason = "", file, storage = {}) {
  const updatedDocuments = getAdmissionDocuments().map((document) => document.id === documentId ? { ...document, status, reason, ...(file ? { file } : {}), ...storage } : document);
  localStorage.setItem(scopedStorageKey(DOCUMENTS_KEY), JSON.stringify(updatedDocuments));
  return updatedDocuments;
}

const databaseDocumentStatusLabels = {
  uploaded: "Uploaded",
  under_verification: "Under Verification",
  verified: "Verified",
  reupload_required: "Re-upload Required",
  rejected: "Rejected",
};

// The browser cache only makes the upload screen feel immediate. The database
// remains the source of truth so a parent sees the same document state after
// signing in from another browser or device.
export function syncAdmissionDocumentsFromDatabase(records = []) {
  const recordsByKey = new Map(records.map((record) => [record.document_key, record]));
  const documents = defaultDocuments.map((document) => {
    const record = recordsByKey.get(document.id);
    if (!record) return { ...document };

    return {
      ...document,
      status: databaseDocumentStatusLabels[record.status] || readableStatus(record.status),
      file: record.file_name || "",
      reason: record.reason || "",
      storageId: record.id,
      sizeBytes: record.size_bytes,
      contentType: record.content_type,
    };
  });
  localStorage.setItem(scopedStorageKey(DOCUMENTS_KEY), JSON.stringify(documents));
  return documents;
}

export function getAdmissionData() {
  try {
    return JSON.parse(sessionStorage.getItem(scopedStorageKey(APPLICATION_DATA_KEY)) || "{}");
  } catch {
    return {};
  }
}

export function syncAdmissionDataFromDatabase(data = {}) {
  const savedData = data && typeof data === "object" ? data : {};
  sessionStorage.setItem(scopedStorageKey(APPLICATION_DATA_KEY), JSON.stringify(savedData));
  return savedData;
}

export function saveAdmissionDraft(accessToken, data, status = "draft") {
  const mergedData = { ...getAdmissionData(), ...data };
  sessionStorage.setItem(scopedStorageKey(APPLICATION_DATA_KEY), JSON.stringify(mergedData));
  const referral = getReferralAttribution();
  const applicationNumber = getNewAdmissionId();
  const documents = getAdmissionDocuments();
  const save = async () => {
    const response = await fetch(`${API_BASE_URL}/applications/draft`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ application_number: applicationNumber, data: mergedData, documents, status, ...referral }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const validationMessage = Array.isArray(result.detail) ? result.detail[0]?.msg : "";
      const fallbackMessage = response.status >= 500
        ? "The application service is temporarily unavailable. Your changes are still on this device; please try again."
        : "Application could not be saved.";
      throw new Error(typeof result.detail === "string" ? result.detail : validationMessage || fallbackMessage);
    }
    return result;
  };

  const queuedSave = draftSaveQueue.then(save, save);
  // Let the next save proceed even if this one fails, while returning the
  // original rejection to its caller so the page can show the error.
  draftSaveQueue = queuedSave.catch(() => {});
  return queuedSave;
}

export async function getRegistrationFee(accessToken, applicationNumber) {
  if (!accessToken || !applicationNumber) throw new Error("Please save the application before paying the registration fee.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/registration-fee`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Registration fee could not be loaded.");
  return result;
}

export async function initiateRegistrationFeePayment(accessToken, applicationNumber) {
  if (!accessToken || !applicationNumber) throw new Error("Please save the application before paying the registration fee.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/registration-fee/initiate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Could not start Easebuzz checkout.");
  return result;
}

export async function verifyRegistrationFeePayment(accessToken, applicationNumber) {
  if (!accessToken || !applicationNumber) throw new Error("Please save the application before checking the registration fee.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/registration-fee/verify`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Could not verify the payment yet. Please try again.");
  return result;
}

export async function recordParentalConsent(accessToken, applicationNumber, consent) {
  if (!accessToken || !applicationNumber) throw new Error("Please save the application before confirming consent.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/parental-consent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(consent),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Parental consent could not be recorded.");
  return result;
}

export async function withdrawParentalConsent(accessToken, applicationNumber, withdrawal) {
  if (!accessToken || !applicationNumber) throw new Error("No saved application was found for this consent request.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/parental-consent/withdraw`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(withdrawal),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Consent withdrawal could not be recorded.");
  return result;
}

export async function uploadAdmissionDocument(accessToken, documentKey, file) {
  if (!accessToken) throw new Error("Please sign in again before uploading a document.");
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(getNewAdmissionId())}/documents/${encodeURIComponent(documentKey)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: formData,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Document could not be uploaded.");
  return result;
}

export async function getAdmissionDocumentRecords(accessToken) {
  if (!accessToken) return [];

  async function requestDocuments(applicationNumber) {
    const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/documents`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 404) return null;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.detail || "Saved documents could not be loaded.");
    return Array.isArray(result) ? result : [];
  }

  const storedApplicationNumber = getStoredAdmissionId();
  if (storedApplicationNumber) {
    const records = await requestDocuments(storedApplicationNumber);
    return records || [];
  }

  // A new browser can have a generated local ID. Resolve the parent's latest
  // record before deciding that no documents exist.
  const currentStatus = await getCurrentAdmissionStatus(accessToken);
  if (!currentStatus?.application?.application_number) return [];
  const records = await requestDocuments(currentStatus.application.application_number);
  return records || [];
}

export async function getAdmissionDocumentFile(accessToken, applicationNumber, documentKey) {
  if (!accessToken || !applicationNumber || !documentKey) throw new Error("Please sign in again before opening this document.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/documents/${encodeURIComponent(documentKey)}`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.detail || "Document could not be opened.");
  }
  return {
    blob: await response.blob(),
    contentType: response.headers.get("content-type") || "application/octet-stream",
  };
}

export async function deleteAdmissionDocument(accessToken, applicationNumber, documentKey) {
  if (!accessToken || !applicationNumber || !documentKey) throw new Error("Please sign in again before deleting this document.");
  const response = await fetch(`${API_BASE_URL}/applications/${encodeURIComponent(applicationNumber)}/documents/${encodeURIComponent(documentKey)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.detail || "Document could not be deleted.");
  }
}

async function requestAdmissionStatus(accessToken, path) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (response.status === 404) return null;

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || "Live application status could not be loaded.");
  return result;
}

function adoptApplicationNumber(status) {
  const applicationNumber = status?.application?.application_number || status?.application_number;
  if (applicationNumber) setNewAdmissionId(applicationNumber);
  return applicationNumber || "";
}

export async function getCurrentAdmissionStatus(accessToken) {
  if (!accessToken) return null;
  const result = await requestAdmissionStatus(accessToken, "/applications/current/status");
  if (result) adoptApplicationNumber(result);
  return result;
}

export async function getParentAdmissionStatuses(accessToken) {
  if (!accessToken) return [];
  return (await requestAdmissionStatus(accessToken, "/applications/statuses")) || [];
}

export async function getAdmissionStatus(accessToken, applicationNumber = getStoredAdmissionId()) {
  if (!accessToken) return null;
  if (!applicationNumber) return getCurrentAdmissionStatus(accessToken);

  const result = await requestAdmissionStatus(accessToken, `/applications/${encodeURIComponent(applicationNumber)}/status`);
  if (result) {
    adoptApplicationNumber(result);
    return result;
  }

  return null;
}
