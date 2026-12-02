"use client";

/**
 * Prints a print-page (e.g. /print/quotation/:id) WITHOUT leaving the current tab:
 * loads it in a hidden iframe, waits for it to say it's ready (data + logo loaded),
 * then opens the browser's print dialog for that frame. The PDF file name follows `title`.
 */
export function printInPlace(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
    const sep = url.includes("?") ? "&" : "?";
    frame.src = `${url}${sep}embed=1`;

    const originalTitle = document.title;
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      document.title = originalTitle;
      setTimeout(() => frame.remove(), 1000);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.contentWindow || e.data?.type !== "kg-print-ready") return;
      // Chrome names the saved PDF after the top page's title
      if (e.data.title) document.title = e.data.title;
      const w = frame.contentWindow!;
      w.addEventListener("afterprint", () => {
        cleanup();
        resolve();
      });
      w.focus();
      w.print();
      // Some browsers never fire afterprint from an iframe — tidy up anyway
      setTimeout(() => {
        cleanup();
        resolve();
      }, 60_000);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The quotation took too long to load for printing. Please try again."));
    }, 30_000);

    window.addEventListener("message", onMessage);
    document.body.appendChild(frame);
  });
}
