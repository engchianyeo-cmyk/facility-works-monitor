export const EVIDENCE_CATEGORIES = ["before", "after", "document"] as const;
/** D-14: "document" is shown as "Other supporting document"; it does not count as Before or After evidence. */
export const EVIDENCE_CATEGORY_LABELS: Record<string, string> = { before: "Before", after: "After", document: "Other supporting document" };
export type EvidenceCategory = typeof EVIDENCE_CATEGORIES[number];
export type EvidenceParent = "work_order" | "incident";
const MUTABLE_WORK_ORDER_EVIDENCE_STATUSES = new Set(["assigned", "in_progress"]);
const FIELD_EXECUTION_ROLES = new Set(["technician", "supervisor", "facility_manager", "administrator"]);

export function canMutateWorkOrderEvidence(input: {
  role: string;
  userId: string;
  assignedTechnicianId: string | null;
  status: string;
  hasActiveFacilityMembership?: boolean;
  correctionOpen?: boolean;
  requesterId?: string | null;
  creatorId?: string | null;
}) {
  // Lifecycle v2: the preparer attaches photos, video and voice notes while drafting.
  const drafting = ["draft", "submitted"].includes(input.status)
    && ((input.role === "technician" && input.assignedTechnicianId === input.userId)
      || (["approver", "supervisor", "facility_manager", "administrator"].includes(input.role) && input.requesterId === input.userId));
  if (drafting) return input.hasActiveFacilityMembership === true || input.role !== "technician";
  return FIELD_EXECUTION_ROLES.has(input.role)
    && (MUTABLE_WORK_ORDER_EVIDENCE_STATUSES.has(input.status) || input.correctionOpen === true)
    && input.assignedTechnicianId === input.userId
    && input.hasActiveFacilityMembership === true;
}
export const MAX_EVIDENCE_BYTES = 50 * 1024 * 1024;
export const SIGNED_ACCESS_SECONDS = 300;

export type EvidenceCleanupContext = { evidenceId: string; parentType: EvidenceParent; parentId: string; registrationCode: string };
export async function compensateEvidenceRegistrationFailure(
  removeNewObject: () => Promise<{ error: { message: string } | null }>,
  context: EvidenceCleanupContext,
  reportOrphan: (event: string, details: EvidenceCleanupContext & { cleanupMessage: string }) => void = console.error,
) {
  const { error } = await removeNewObject();
  if (!error) return { orphaned: false as const };
  reportOrphan("evidence_orphaned_storage_object", { ...context, cleanupMessage: error.message });
  return { orphaned: true as const };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Map([
  ["image/jpeg", ["jpg", "jpeg"]], ["image/png", ["png"]],
  ["image/webp", ["webp"]], ["application/pdf", ["pdf"]],
  ["video/mp4", ["mp4"]], ["video/webm", ["webm"]],
  ["audio/mpeg", ["mp3"]], ["audio/wav", ["wav"]],
  ["audio/x-wav", ["wav"]], ["audio/webm", ["webm"]],
  ["audio/mp4", ["m4a", "mp4"]],
  ["audio/x-m4a", ["m4a"]], ["audio/ogg", ["ogg", "oga", "opus"]],
]);

export function cleanFilename(value: string) {
  const leaf = value.replaceAll("\\", "/").split("/").pop() ?? "evidence";
  return leaf.normalize("NFKC").replace(/[^A-Za-z0-9._ -]/g, "_").replace(/\s+/g, " ").slice(0, 120) || "evidence";
}
export function validParent(type: unknown, id: unknown): type is EvidenceParent {
  return (type === "work_order" || type === "incident") && typeof id === "string" && UUID.test(id);
}
export function validCategory(value: unknown): value is EvidenceCategory { return EVIDENCE_CATEGORIES.includes(value as EvidenceCategory); }
export function validateEvidenceFile(file: File, bytes: Uint8Array): string | null {
  if (!file.size || file.size > MAX_EVIDENCE_BYTES) return "File must be between 1 byte and 50 MB.";
  const extensions = TYPES.get(file.type);
  const extension = cleanFilename(file.name).split(".").pop()?.toLowerCase();
  if (!extensions || !extension || !extensions.includes(extension)) return /\.(docx?|xlsx?|pptx?)$/i.test(file.name) ? "Word, Excel and PowerPoint files cannot be uploaded. Save it as PDF first (File > Save As > PDF), then upload the PDF." : "Use a JPEG, PNG, WebP, MP4, WebM, MP3, WAV, M4A, Ogg/Opus, or PDF file.";
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes.length >= 8 && bytes.slice(0, 8).every((value, index) => value === [137,80,78,71,13,10,26,10][index]);
  const webp = new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  const pdf = new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  const mp4 = new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp";
  const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const mp3 = new TextDecoder().decode(bytes.slice(0, 3)) === "ID3"
    || (bytes.length >= 4 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
      && (bytes[1] & 0x06) !== 0 && (bytes[1] & 0x18) !== 0x08
      && (bytes[2] & 0xf0) !== 0 && (bytes[2] & 0xf0) !== 0xf0 && (bytes[2] & 0x0c) !== 0x0c);
  const wav = bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF"
    && new TextDecoder().decode(bytes.slice(8, 12)) === "WAVE";
  const ogg = bytes.length >= 4 && new TextDecoder().decode(bytes.slice(0, 4)) === "OggS";
  if (!({ "image/jpeg": jpeg, "image/png": png, "image/webp": webp, "video/mp4": mp4, "video/webm": webm, "application/pdf": pdf,
    "audio/mpeg": mp3, "audio/wav": wav, "audio/x-wav": wav, "audio/webm": webm, "audio/mp4": mp4, "audio/x-m4a": mp4, "audio/ogg": ogg }[file.type])) return "File content does not match its declared type.";
  return null;
}
