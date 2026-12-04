// Datadog RUM is started from <DatadogRum /> (src/app/components/DatadogRum.tsx)
// once the page is idle. Next calls this hook on every client-side navigation;
// forward it to the Datadog Next.js plugin without loading the SDK up front.
const applicationId = process.env.NEXT_PUBLIC_DATADOG_RUM_APPLICATION_ID;
const clientToken = process.env.NEXT_PUBLIC_DATADOG_RUM_CLIENT_TOKEN;

export function onRouterTransitionStart(url: string) {
  if (!applicationId || !clientToken) return;
  void import("@datadog/browser-rum-nextjs").then((m) => m.onRouterTransitionStart(url));
}
