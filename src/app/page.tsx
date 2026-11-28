import { DocFlowWorkspace } from "@/components/DocFlowWorkspace";
import { GEMINI_MODEL } from "@/lib/ai/gemini";

export default function HomePage() {
  return <DocFlowWorkspace activeModel={GEMINI_MODEL} />;
}
