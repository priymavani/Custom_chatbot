import { ChatContainer } from "@/components/chat/ChatContainer";
import { getAiConfig } from "@/config/ai.config";
import { getFeatureAndLimitsConfig } from "@/config/attachment.config";
import { getGuestConfig } from "@/config/app.config";
import { getCurrentUser, getSessionTokenFromCookies } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let user = null;
  const authToken = await getSessionTokenFromCookies();
  if (authToken) {
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
  }

  const { providerName, model, modelDisplayName } = getAiConfig();
  const guestConfig = getGuestConfig();
  const featuresConfig = getFeatureAndLimitsConfig();

  return (
    <ChatContainer
      initialUser={user}
      guestEnabled={guestConfig.enabled}
      guestMaxRequests={guestConfig.maxRequests}
      chatExportEnabled={featuresConfig.chatExportEnabled}
      chatSharingEnabled={featuresConfig.chatSharingEnabled}
      providerName={providerName}
      modelId={model}
      modelName={modelDisplayName}
    />
  );
}
