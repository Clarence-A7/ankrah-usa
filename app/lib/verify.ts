import "server-only";
import Anthropic from "@anthropic-ai/sdk";

// ── Carrier face verification ────────────────────────────────────────────────
// Compares a fresh "arrival" selfie (taken at a pickup address) against the
// driver's enrolment selfie, to confirm the same person is physically making
// the collection. Used by the per-collect gate in app/actions/carrier-link.ts.
//
// Verdicts:
//   match     → clearly the same person        → collect proceeds
//   mismatch  → clearly a different person      → fail (counts toward the hold)
//   uncertain → the model can't tell            → fail (counts toward the hold)
//   error     → no API key / bad image / outage → fail OPEN (allow + flag)
//
// The error = fail-open rule is deliberate: an infrastructure problem on our
// side must never strand a legitimate driver at a customer's door. Identity
// failures (mismatch/uncertain) still gate the pickup; only our own outages
// let a collect through, and those are flagged "unverified" for admin review.

export type FaceVerdict = "match" | "uncertain" | "mismatch" | "error";

export interface FaceMatchResult {
  verdict: FaceVerdict;
  rationale: string;
}

// Default to the project's default model; override per-deployment (e.g. to a
// cheaper model for this high-volume, latency-sensitive check) via env.
const VERIFY_MODEL = process.env.CARRIER_VERIFY_MODEL || "claude-opus-5-5";

type ImgMedia = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

function parseDataUrl(dataUrl: unknown): { media: ImgMedia; data: string } | null {
  if (typeof dataUrl !== "string") return null;
  const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  let media = m[1].toLowerCase();
  if (media === "image/jpg") media = "image/jpeg";
  return { media: media as ImgMedia, data: m[2] };
}

function readVerdict(text: string): FaceMatchResult {
  // The model is asked for strict JSON, but be defensive: pull the first object.
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return { verdict: "error", rationale: "No verdict returned." };
    const obj = JSON.parse(text.slice(start, end + 1)) as { verdict?: unknown; rationale?: unknown };
    const v = String(obj.verdict ?? "").toLowerCase();
    const rationale = typeof obj.rationale === "string" ? obj.rationale.slice(0, 280) : "";
    if (v === "match" || v === "mismatch" || v === "uncertain") {
      return { verdict: v, rationale };
    }
    // Parsed, but not a recognized verdict → treat as an infra/format problem.
    return { verdict: "error", rationale: rationale || "Unrecognized verdict." };
  } catch {
    return { verdict: "error", rationale: "Could not read the verification result." };
  }
}

export async function matchSelfies(
  reference: string,
  candidate: string,
): Promise<FaceMatchResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { verdict: "error", rationale: "Face verification is not configured (no API key)." };
  }
  const ref = parseDataUrl(reference);
  const cand = parseDataUrl(candidate);
  if (!ref || !cand) {
    return { verdict: "error", rationale: "A reference or arrival photo was missing or invalid." };
  }

  try {
    const client = new Anthropic({ apiKey });
    const res = await client.messages.create({
      model: VERIFY_MODEL,
      max_tokens: 1024,
      output_config: { effort: "low" },
      system:
        "You verify driver identity for a parcel-pickup service. You are given two photos: " +
        "a REFERENCE selfie taken when the driver enrolled, and a CANDIDATE selfie just taken at " +
        "a pickup address. Decide whether they show the same person. Judge facial identity only; " +
        "ignore lighting, angle, background, clothing, headwear and image quality. Be conservative: " +
        'if you cannot tell with confidence, answer "uncertain". ' +
        'Reply with ONLY a JSON object, no prose: {"verdict":"match"|"mismatch"|"uncertain","rationale":"<=20 words"}.',
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "REFERENCE (enrolment selfie):" },
            { type: "image", source: { type: "base64", media_type: ref.media, data: ref.data } },
            { type: "text", text: "CANDIDATE (selfie just taken at the pickup):" },
            { type: "image", source: { type: "base64", media_type: cand.media, data: cand.data } },
            { type: "text", text: "Same person? Reply with the JSON object only." },
          ],
        },
      ],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return readVerdict(text);
  } catch (e) {
    console.error("matchSelfies failed:", e);
    return { verdict: "error", rationale: "The verification service could not be reached." };
  }
}
