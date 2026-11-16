import "@/server/storage/private-storage.server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { IMAGE_COLLECTIONS } from "@/lib/discovery-fields";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { DiscoveryImageSourceError, readDiscoveryImage } from "@/server/discoveries/discovery-images";
import { validationError } from "../../../../request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const paramsSchema = z.object({
  id: z.string().uuid(),
  collection: z.enum(IMAGE_COLLECTIONS),
  index: z.string().regex(/^\d{1,2}$/).transform(Number),
});
const querySchema = z.object({ size: z.enum(["thumb", "preview"]).default("thumb") }).strict();

export async function GET(request: Request, context: { params: Promise<{ id: string; collection: string; index: string }> }) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const params = paramsSchema.safeParse(await context.params);
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success || !query.success) throw validationError("Invalid image request.");
    const { id, collection, index } = params.data;
    const bytes = await readDiscoveryImage(prisma, actor, id, collection, index, query.data.size);
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "Vary": "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Disposition": 'inline; filename="discovery-image.webp"',
    } });
  } catch (error) {
    if (error instanceof DiscoveryImageSourceError) {
      // Do not log the record ID, object key, credentials, or decoder details.
      console.error("Discovery image preview failed", {
        stage: error.stage,
        storageStatus: error.storageStatus ?? null,
      });
      return noStoreJson({
        error: { code: "DISCOVERY_IMAGE_UNAVAILABLE", message: "Image is temporarily unavailable." },
      }, 500);
    }
    return authErrorResponse(error);
  }
}
