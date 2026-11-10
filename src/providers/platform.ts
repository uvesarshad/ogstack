import * as obsidian from "obsidian";

// CLI providers spawn a child process, which only exists in Obsidian Desktop
// (Electron). On mobile they cannot work. Defensive: when `Platform` is missing
// (unit tests, older hosts) we assume desktop so nothing is blocked by accident.
// The try/catch matters: a mocked module throws on a missing export.
export function isDesktop(): boolean {
  try {
    const platform = (obsidian as unknown as { Platform?: { isDesktop?: boolean } }).Platform;
    return platform?.isDesktop !== false;
  } catch {
    return true;
  }
}

export function cliUnavailableOnMobile(provider: string): Error {
  return new Error(
    `The ${provider} provider needs Obsidian Desktop (it runs a program on your computer) and cannot be used on mobile. Pick an API provider such as Claude, OpenAI, Gemini or Grok in Settings → ogstack.`
  );
}
