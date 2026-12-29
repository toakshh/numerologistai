import { LegalPageView } from "@/components/LegalPageView";
import { LEGAL } from "@/lib/legal";

export const metadata = { title: `${LEGAL["delete-account"].title}, Numerologist AI` };
export default function Page() {
  return <LegalPageView page="delete-account" />;
}
