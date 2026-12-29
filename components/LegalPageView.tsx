import { LEGAL, type LegalPage } from "@/lib/legal";
import { LegalText } from "./Legal";

export function LegalPageView({ page }: { page: LegalPage }) {
  return <main className="legal"><a className="link" href="/">Numerologist AI</a><h1>{LEGAL[page].title}</h1><p className="quiet">Last updated {LEGAL[page].updated}</p><LegalText page={page} /></main>;
}
