"use client";

import { useEffect, useState, type ComponentType } from "react";

/**
 * Datadog Real User Monitoring, started once the page has settled instead of in
 * the critical path. The RUM SDK + Next.js plugin are ~300KB of JavaScript
 * (parsed on every page, including the static ones), so they are imported
 * dynamically when the browser is idle (or after at most ~3s) rather than
 * bundled into the first load. Same configuration and sampling as before; the
 * initial page view is still captured (RUM reads the browser's own navigation and
 * paint timing when it starts). Does nothing when the keys aren't configured.
 */
export default function DatadogRum() {
  const [Tracker, setTracker] = useState<ComponentType | null>(null);

  useEffect(() => {
    const applicationId = process.env.NEXT_PUBLIC_DATADOG_RUM_APPLICATION_ID;
    const clientToken = process.env.NEXT_PUBLIC_DATADOG_RUM_CLIENT_TOKEN;
    if (!applicationId || !clientToken) return;

    let cancelled = false;
    const start = async () => {
      const [{ datadogRum }, { nextjsPlugin, DatadogAppRouter }] = await Promise.all([
        import("@datadog/browser-rum"),
        import("@datadog/browser-rum-nextjs"),
      ]);
      if (cancelled) return;
      datadogRum.init({
        applicationId,
        clientToken,
        site: process.env.NEXT_PUBLIC_DATADOG_SITE || "datadoghq.com",
        service: "value-search-app",
        env: process.env.NEXT_PUBLIC_DATADOG_ENV || process.env.NODE_ENV,
        version: process.env.NEXT_PUBLIC_APP_VERSION,
        sessionSampleRate: 100,
        sessionReplaySampleRate: 0,
        trackUserInteractions: true,
        trackResources: true,
        trackLongTasks: true,
        // Injects W3C tracecontext headers into same-origin fetch/XHR calls so
        // the frontend RUM view links up with the backend OpenTelemetry traces
        // (see src/instrumentation.ts) into one end-to-end trace in Datadog.
        allowedTracingUrls: [
          {
            match: (url: string) => url.startsWith(window.location.origin),
            propagatorTypes: ["tracecontext"],
          },
        ],
        plugins: [nextjsPlugin()],
      });
      setTracker(() => DatadogAppRouter);
    };

    // Safari has no requestIdleCallback; fall back to a short timer there.
    const hasIdle = typeof window.requestIdleCallback === "function";
    const handle = hasIdle
      ? window.requestIdleCallback(() => void start(), { timeout: 3000 })
      : window.setTimeout(() => void start(), 1500);

    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, []);

  return Tracker ? <Tracker /> : null;
}
