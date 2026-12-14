import { ChatContainer } from "@/components/chat/ChatContainer";
import { getAiConfig } from "@/config/ai.config";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const { providerName, model, modelDisplayName } = getAiConfig();

  return (
    <ChatContainer
      providerName={providerName}
      modelId={model}
      modelName={modelDisplayName}
    />
  );
}
