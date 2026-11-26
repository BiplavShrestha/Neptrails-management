import { DeletedItems } from "@/components/deletion/deleted-items";
import { requireAppSection } from "@/server/auth/page-access";

export default async function DeletedItemsPage() {
  const user = await requireAppSection("deletedItems");
  return <DeletedItems key={user.id} userId={user.id} />;
}
