import { redirect } from "next/navigation";
import { requireAppSection } from "@/server/auth/page-access";

// Preserve existing bookmarks while Call info becomes the property information page.
export default async function PhoneContactsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAppSection("discoveries");
  if (!user.permissions.includes("DISCOVERY_VIEW")) redirect("/app/unauthorized");
  const { id } = await params;
  redirect(`/app/discoveries/${encodeURIComponent(id)}/call-info`);
}
