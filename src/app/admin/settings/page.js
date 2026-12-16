import { getAttachmentConfig, getFeatureAndLimitsConfig } from "@/config/attachment.config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const attCfg = getAttachmentConfig();
  const featCfg = getFeatureAndLimitsConfig();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Environment Feature Flags &amp; Limits</h1>
        <p className="text-xs text-muted-foreground">
          Server-controlled read-only view of configured quotas and capability toggles. Secrets are never displayed.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4 text-xs space-y-2">
          <h2 className="text-sm font-semibold">Feature Flags</h2>
          <p>File Uploads Enabled: <span className="font-mono">{String(attCfg.fileUploadEnabled)}</span></p>
          <p>Guest Uploads Enabled: <span className="font-mono">{String(attCfg.guestFileUploadEnabled)}</span></p>
          <p>Document RAG Enabled: <span className="font-mono">{String(attCfg.documentRagEnabled)}</span></p>
          <p>Chat Export Enabled: <span className="font-mono">{String(featCfg.chatExportEnabled)}</span></p>
          <p>Chat Sharing Enabled: <span className="font-mono">{String(featCfg.chatSharingEnabled)}</span></p>
          <p>Custom Instructions Enabled: <span className="font-mono">{String(featCfg.customInstructionsEnabled)}</span></p>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 text-xs space-y-2">
          <h2 className="text-sm font-semibold">Resource &amp; Processing Caps</h2>
          <p>Max File Size: <span className="font-mono">{attCfg.maxSizeMb} MB</span></p>
          <p>Max Storage Per User: <span className="font-mono">{attCfg.maxStorageMbPerUser} MB</span></p>
          <p>Max PDF Pages: <span className="font-mono">{attCfg.documentMaxPages}</span></p>
          <p>Daily User AI Limit: <span className="font-mono">{featCfg.userDailyAiRequestLimit}</span></p>
          <p>Daily User Search Limit: <span className="font-mono">{featCfg.userDailySearchLimit}</span></p>
          <p>Daily Global AI Limit: <span className="font-mono">{featCfg.globalDailyAiRequestLimit}</span></p>
        </div>
      </div>
    </div>
  );
}
