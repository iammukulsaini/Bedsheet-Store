import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/guards";
import { verifySameOriginRequest } from "@/lib/csrf";
import { logError } from "@/lib/logger";
import { checkPersistentRateLimit } from "@/server/security/rate-limit";
import { getImageStorage } from "@/server/storage/image-storage";
import { ImageValidationError, validateUploadedImage } from "@/server/storage/image-validation";

export async function POST(request: Request) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json({ error: originCheck.reason }, { status: 403 });
  }

  const { errorResponse } = await requireAdminApi();
  if (errorResponse) {
    return errorResponse;
  }

  const rate = await checkPersistentRateLimit(request, "admin-uploads", 10 * 60 * 1000, 40);
  if (rate.limited) {
    return NextResponse.json(
      { error: "Upload rate limit reached. Please wait a moment before uploading again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Upload must be sent as multipart/form-data." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Please attach an image file." }, { status: 400 });
  }

  try {
    const validated = await validateUploadedImage(file);
    const storage = getImageStorage();
    const uploaded = await storage.uploadImage({
      buffer: validated.buffer,
      key: validated.key,
      mimeType: validated.mimeType,
    });

    return NextResponse.json(uploaded, { status: 201 });
  } catch (error) {
    if (error instanceof ImageValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    logError("admin_uploads.failed", error);
    return NextResponse.json({ error: "Image upload failed." }, { status: 500 });
  }
}
