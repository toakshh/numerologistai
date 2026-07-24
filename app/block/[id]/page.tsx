import { DEFAULT_BLOCKS } from "@/lib/defaultBlocks";
import BlockView from "@/components/BlockView";

// Static export needs every dynamic [id] pre-rendered. The 8 default block
// ids cover the bundled catalog so each block route ships in the export.
export function generateStaticParams() {
  return DEFAULT_BLOCKS.map((b) => ({ id: b.id }));
}

export default function BlockPage({ params }: { params: { id: string } }) {
  return <BlockView blockId={params.id} />;
}
